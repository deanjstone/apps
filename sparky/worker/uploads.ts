// Uploads from the phone. A bill or an Emporia export is checked before anything is written, the
// raw bytes go to R2 under their SHA-256, the rows go to D1 in one atomic batch, and the file is
// recorded in `uploads` in that same batch. A file is keyed by its bytes, so the same file twice
// is recorded once and answers 200. A refused file is never stored: its reason is in the response,
// and the screen shows it.

import { linesAgree } from "../src/domain/bill-lines.ts";
import { parseExport, ResolutionMismatch, type Resolution, type Row } from "../scripts/seed/emporia.ts";
import type { D1Database, D1Statement, FileBucket } from "./api.ts";
import { readCsvsFromZip, ZipRefused, type CsvEntry } from "./zip.ts";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_EXPORT_ROWS = 20_000;
const INGEST_PAGE_ROWS = 20_000;
const MAX_BILLS_LISTED = 500;
const LIST_LIMIT = 50;
const INGEST_CHUNK_ROWS = 2_000;
const FILE_NAME_PATTERN = /^[A-Za-z0-9(][A-Za-z0-9._ ()-]{0,119}$/;
const DATASET_KEY = "seed/dataset.json";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT_PATTERN = /^\d{1,12}$/;
const HTML_PATTERN = /<(!doctype\s+html|html|body|table|div|p)[\s>]/i;
const CHANNELS = ["rest", "c1", "c2", "c3"] as const;
type Channel = (typeof CHANNELS)[number];

export type UploadDeps = { DB: D1Database; DATA: FileBucket };

class UploadRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "UploadRefused";
  }
}

interface UploadRecord {
  sha256: string;
  kind: "bill" | "emporia";
  file_name: string;
  bytes: number;
  rows: number;
  detail: string;
  received_at: string;
}

interface ReadingRecord {
  at: string;
  channel: string;
  kwh: number;
  seconds: number;
  source_end: string;
  source_partial: number;
}

interface BillRecord {
  id: string;
  period_start: string;
  period_end: string;
  amount_cents: number;
  file_name: string | null;
  kwh: number | null;
  peak_kwh: number | null;
  off_peak_kwh: number | null;
  general_kwh: number | null;
}

type BilledKwh = Pick<BillRecord, "kwh" | "peak_kwh" | "off_peak_kwh" | "general_kwh">;
const KWH_FIELDS = ["kwh", "peak_kwh", "off_peak_kwh", "general_kwh"] as const;
const KWH_PATTERN = /^\d{1,7}(\.\d{1,3})?$/;
const MAX_BILL_DAYS = 400;

const respond = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

const extensionOf = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

const isChannel = (value: string): value is Channel => (CHANNELS as readonly string[]).includes(value);

// A bill is one file with its period and amount: the same file sent with a corrected amount is a new bill.
function billFingerprintInput(bytes: ArrayBuffer, details: BillDetails): ArrayBuffer {
  const typed = KWH_FIELDS.some((field) => details[field] !== null) ? `|${KWH_FIELDS.map((field) => details[field]).join("|")}` : "";
  const suffix = new TextEncoder().encode(`|${details.start}|${details.end}|${details.amountCents}${typed}`);
  const combined = new Uint8Array(bytes.byteLength + suffix.byteLength);
  combined.set(new Uint8Array(bytes), 0);
  combined.set(suffix, bytes.byteLength);
  return combined.buffer;
}

const billId = (fingerprint: string): string => `upload-${fingerprint.slice(0, 16)}`;

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A real calendar date: Date.UTC rolls 30 February or month 13 over, so the value must survive a round trip.
const isIsoDate = (value: string | null): value is string => {
  if (value === null || !DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.toISOString().slice(0, 10) === value
  );
};

function checkBillType(extension: string, bytes: ArrayBuffer): void {
  if (extension === "pdf") {
    const head = new TextDecoder().decode(bytes.slice(0, 5));
    if (head !== "%PDF-") throw new UploadRefused(415, "not_a_pdf", "The file is named .pdf but is not a PDF. Pick the real bill file.");
    return;
  }
  if (extension === "html" || extension === "htm") {
    const head = new TextDecoder().decode(bytes.slice(0, 4096));
    if (!HTML_PATTERN.test(head)) {
      throw new UploadRefused(415, "not_html", "The file is named .html but is not an HTML page. Save the bill page again and pick it.");
    }
    return;
  }
  throw new UploadRefused(415, "unsupported_type", "Sparky takes bills as a PDF or a saved HTML page. Pick one of those.");
}

type BillDetails = { start: string; end: string; amountCents: number } & BilledKwh;

// The kWh figures are optional: an empty field stays unknown, never a figure worked out from the monitor.
function billedKwh(url: URL): BilledKwh {
  const billed: BilledKwh = { kwh: null, peak_kwh: null, off_peak_kwh: null, general_kwh: null };
  for (const field of KWH_FIELDS) {
    const value = url.searchParams.get(field) ?? "";
    if (value === "") continue;
    if (!KWH_PATTERN.test(value)) {
      throw new UploadRefused(400, "bad_bill_kwh", "Enter each kWh figure as a number with three decimals at most, or leave it empty.");
    }
    billed[field] = Number(value);
  }
  if (billed.kwh === 0) {
    throw new UploadRefused(400, "bad_bill_kwh", "A bill's total kWh cannot be zero. Enter the total from the bill, or leave it empty.");
  }
  checkBilledLines(billed);
  return billed;
}

// The typed lines must add up to the typed total, within the tolerance the bill lines use.
function checkBilledLines(billed: BilledKwh): void {
  const lines = [billed.peak_kwh, billed.off_peak_kwh, billed.general_kwh].filter((line) => line !== null);
  if (billed.kwh !== null && lines.length > 0) {
    const added = lines.reduce((total, line) => total + line, 0);
    if (!linesAgree(added, billed.kwh)) {
      throw new UploadRefused(400, "bill_lines_mismatch", `The kWh lines add up to ${added.toFixed(2)}, but the total is ${billed.kwh.toFixed(2)}. Check them against the bill.`);
    }
  }
}

type Period = { period_start: string; period_end: string };

// Shares a day with the period, without being the same period: those days would be counted twice.
const OVERLAPS = "period_start <= ? AND period_end >= ? AND NOT (period_start = ? AND period_end = ?)";
const overlapValues = (details: BillDetails) => [details.end, details.start, details.start, details.end];

async function overlappingBill(db: D1Database, details: BillDetails): Promise<Period | null> {
  const { results } = await db
    .prepare(`SELECT period_start, period_end FROM bills WHERE ${OVERLAPS} LIMIT 1`)
    .bind(...overlapValues(details))
    .all<Period>();
  return results[0] ?? null;
}

// The bills of the stored dataset live in R2, not the database. A dataset that cannot be read fails the upload.
async function overlappingStoredBill(bucket: FileBucket, details: BillDetails): Promise<Period | null> {
  const stored = await bucket.get(DATASET_KEY);
  if (stored === null) return null;
  const { bills } = (await new Response(stored.body).json()) as { bills: Array<{ start: string; end: string }> };
  const found = bills.find(
    (bill) => bill.start <= details.end && bill.end >= details.start && !(bill.start === details.start && bill.end === details.end),
  );
  return found === undefined ? null : { period_start: found.start, period_end: found.end };
}

const overlapRefusal = (held: Period, advice: string) =>
  new UploadRefused(
    409,
    "bill_overlaps",
    `This bill's period shares days with the bill for ${held.period_start} to ${held.period_end}. Check the start and end dates you typed. ${advice}`,
  );

async function refuseOverlap(deps: UploadDeps, details: BillDetails): Promise<void> {
  const stored = await overlappingStoredBill(deps.DATA, details);
  if (stored !== null) throw overlapRefusal(stored, "That bill is part of the stored data and cannot be removed here.");
  const held = await overlappingBill(deps.DB, details);
  if (held !== null) {
    throw overlapRefusal(held, "If they are right and the held bill is the wrong one, remove it on its detail screen in Bills, then send this one again.");
  }
}

// A general line and peak or off-peak lines can each be the whole of a bill, so joining one kind to the other
// with no total to check them against could count the same usage twice.
function joinsLineKinds(upload: BilledKwh, held: BilledKwh): boolean {
  const added = (field: "peak_kwh" | "off_peak_kwh" | "general_kwh") => upload[field] !== null && held[field] === null;
  const kept = (field: "peak_kwh" | "off_peak_kwh" | "general_kwh") => upload[field] === null && held[field] !== null;
  return (
    (added("general_kwh") && (kept("peak_kwh") || kept("off_peak_kwh"))) ||
    ((added("peak_kwh") || added("off_peak_kwh")) && kept("general_kwh"))
  );
}

// A figure the upload leaves blank keeps the held bill's figure for the same period, the same form sent again
// included. The merged figures must still agree with each other, or the upload is refused before anything is written.
async function mergeHeldKwh(db: D1Database, details: BillDetails): Promise<BilledKwh> {
  const { results } = await db
    .prepare("SELECT kwh, peak_kwh, off_peak_kwh, general_kwh FROM bills WHERE period_start = ? AND period_end = ? LIMIT 1")
    .bind(details.start, details.end)
    .all<BilledKwh>();
  const held = results[0];
  const merged: BilledKwh = { kwh: null, peak_kwh: null, off_peak_kwh: null, general_kwh: null };
  for (const field of KWH_FIELDS) merged[field] = details[field] ?? held?.[field] ?? null;
  const advice =
    "Some of these figures come from the bill already held for this period. Type every figure on the bill, or, if the held bill is wrong, remove it on its detail screen in Bills, then send this one.";
  if (held !== undefined && merged.kwh === null && joinsLineKinds(details, held)) {
    throw new UploadRefused(
      400,
      "bill_lines_mismatch",
      `A general line and peak or off-peak lines would be added together with no total to check them. Type the bill's total kWh together with every line. ${advice}`,
    );
  }
  try {
    checkBilledLines(merged);
    checkLinesNotZero(merged);
  } catch (error) {
    if (held === undefined || !(error instanceof UploadRefused)) throw error;
    throw new UploadRefused(error.status, error.code, `${error.message} ${advice}`);
  }
  return merged;
}

function checkLinesNotZero(billed: BilledKwh): void {
  const lines = [billed.peak_kwh, billed.off_peak_kwh, billed.general_kwh].filter((line) => line !== null);
  if (lines.length > 0 && lines.every((line) => line === 0)) {
    throw new UploadRefused(400, "bad_bill_kwh", "A bill's kWh lines cannot all be zero. Enter the lines from the bill, or leave them empty.");
  }
}

function billDetails(url: URL): BillDetails {
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  if (!isIsoDate(start) || !isIsoDate(end) || start > end) {
    throw new UploadRefused(400, "bad_bill_period", "A bill needs a real start date and end date, with start on or before end. Check the dates and try again.");
  }
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  if (days > MAX_BILL_DAYS) {
    throw new UploadRefused(400, "bad_bill_period", `A bill covers one billing period, at most ${MAX_BILL_DAYS} days. Check the start and end dates and try again.`);
  }
  const amount = url.searchParams.get("amount_cents") ?? "";
  if (!AMOUNT_PATTERN.test(amount)) {
    throw new UploadRefused(400, "bad_bill_amount", "Enter the amount due in dollars, using numbers and two decimals at most.");
  }
  return { start, end, amountCents: Number(amount), ...billedKwh(url) };
}

function resolutionOf(url: URL): Resolution {
  const resolution = url.searchParams.get("resolution");
  if (resolution !== "15MIN" && resolution !== "1H") {
    throw new UploadRefused(400, "bad_resolution", "Choose whether the Emporia export is 15-minute or hourly, then upload it again.");
  }
  return resolution;
}

function parseZipEntries(entries: CsvEntry[], resolution: Resolution): Row[] {
  const parsed: Row[][] = [];
  const errors: Error[] = [];
  let anyTooLarge = false;
  for (const entry of entries) {
    // An entry over the cap is never parsed, and it only refuses the upload when no other entry is the export.
    if (dataLineCount(entry.text) > MAX_EXPORT_ROWS) {
      anyTooLarge = true;
      continue;
    }
    try {
      parsed.push(parseExport(entry.text, resolution));
    } catch (error) {
      errors.push(error instanceof Error ? error : new Error("unknown reason"));
    }
  }
  if (parsed.length === 1) return parsed[0]!;
  if (parsed.length > 1) {
    throw new UploadRefused(422, "ambiguous_export", `The zip holds ${parsed.length} exports that match. Put one export in the zip and try again.`);
  }
  if (anyTooLarge) {
    throw new UploadRefused(413, "too_many_rows", `The export has more than ${MAX_EXPORT_ROWS} rows; sparky takes up to ${MAX_EXPORT_ROWS} per file. Split it by month.`);
  }
  // A file of the other interval is not the fault of this one: report the fault of the file that was picked.
  const fault = errors.find((error) => !(error instanceof ResolutionMismatch)) ?? errors[0];
  const reason = fault?.message ?? "unknown reason";
  throw new UploadRefused(422, "unreadable_export", `The Emporia export could not be read: ${reason}`);
}

// The data rows of a CSV: its non-empty lines after the header. Counted before any row is parsed.
function dataLineCount(text: string): number {
  let lines = 0;
  let start = 0;
  while (start < text.length) {
    const end = text.indexOf("\n", start);
    const stop = end === -1 ? text.length : end;
    if (text.slice(start, stop).trim() !== "") lines += 1;
    if (end === -1) break;
    start = end + 1;
  }
  return Math.max(0, lines - 1);
}

async function readExport(extension: string, bytes: ArrayBuffer, resolution: Resolution): Promise<Row[]> {
  let entries: CsvEntry[];
  if (extension === "csv") {
    entries = [{ name: "export.csv", text: new TextDecoder().decode(bytes) }];
  } else if (extension === "zip") {
    try {
      entries = await readCsvsFromZip(new Uint8Array(bytes), MAX_UPLOAD_BYTES);
    } catch (error) {
      if (error instanceof ZipRefused) throw new UploadRefused(422, "unreadable_zip", `The zip file could not be read: ${error.message}.`);
      throw new UploadRefused(422, "unreadable_zip", "The zip file could not be read. Check the file and try again.");
    }
  } else {
    throw new UploadRefused(415, "unsupported_type", "An Emporia export must be a CSV, or the zip it comes in. Pick that file.");
  }
  const rows = parseZipEntries(entries, resolution);
  if (rows.length === 0) throw new UploadRefused(422, "no_rows", "The Emporia export has no readings in it. Pick an export with data.");
  if (rows.length > MAX_EXPORT_ROWS) {
    throw new UploadRefused(413, "too_many_rows", `The export has ${rows.length} rows; sparky takes up to ${MAX_EXPORT_ROWS} per file. Split it by month.`);
  }
  return rows;
}

// The export's own end: where its last interval stops.
const exportEndOf = (rows: Row[]): number => Math.max(...rows.map((row) => row.t + row.dur));

// The one rule for a stored reading (the app applies the same one against the seed). Each channel is its own
// row: a complete interval beats a part-finished one; two complete ones go to the later export end and two
// part-finished ones to the higher house total; a tie goes to the later upload, so a file sent again counts.
export const UPSERT_WINNER = `ON CONFLICT (channel, at, seconds) DO UPDATE SET
  kwh = excluded.kwh, source_sha = excluded.source_sha, source_end = excluded.source_end,
  source_partial = excluded.source_partial, source_total = excluded.source_total
WHERE excluded.source_partial < readings.source_partial
  OR (excluded.source_partial = readings.source_partial AND CASE excluded.source_partial
    WHEN 1 THEN excluded.source_total >= readings.source_total
    ELSE excluded.source_end >= readings.source_end END)`;

function readingStatements(db: D1Database, rows: Row[], sha256: string): D1Statement[] {
  const lastEnd = exportEndOf(rows);
  const end = new Date(lastEnd * 1000).toISOString();
  const statements: D1Statement[] = [];
  for (const [channelIndex, channel] of CHANNELS.entries()) {
    for (let start = 0; start < rows.length; start += INGEST_CHUNK_ROWS) {
      const chunk = rows.slice(start, start + INGEST_CHUNK_ROWS);
      const payload = JSON.stringify(
        chunk.map((row) => [
          new Date(row.t * 1000).toISOString(),
          row.kwh[channelIndex],
          row.dur,
          row.t + row.dur === lastEnd ? 1 : 0,
          row.kwh.reduce((total, value) => total + value, 0),
        ]),
      );
      statements.push(
        db
          .prepare(
            `INSERT INTO readings (channel, at, kwh, seconds, source_sha, source_end, source_partial, source_total)
             SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?, ?,
               json_extract(value, '$[3]'), json_extract(value, '$[4]')
             FROM json_each(?) WHERE true
             ${UPSERT_WINNER}`,
          )
          .bind(channel, sha256, end, payload),
      );
    }
  }
  return statements;
}

// A bill for a period already held replaces it: the old rows go in the same batch as the new one.
async function replacedBills(db: D1Database, details: BillDetails, id: string): Promise<{ statements: D1Statement[]; files: string[] }> {
  const others = "SELECT substr(id, 8) FROM bills WHERE period_start = ? AND period_end = ? AND id <> ?";
  const { results } = await db
    .prepare(`SELECT sha256 FROM uploads WHERE kind = 'bill' AND substr(sha256, 1, 16) IN (${others})`)
    .bind(details.start, details.end, id)
    .all<{ sha256: string }>();
  return {
    statements: [
      db.prepare(`DELETE FROM uploads WHERE kind = 'bill' AND substr(sha256, 1, 16) IN (${others})`).bind(details.start, details.end, id),
      db.prepare("DELETE FROM bills WHERE period_start = ? AND period_end = ? AND id <> ?").bind(details.start, details.end, id),
    ],
    files: results.map((file) => `uploads/${file.sha256}`),
  };
}

// Run after the batch: the new bill is already stored, so a file left behind is reported rather than thrown.
async function removeReplaced(bucket: FileBucket, keys: string[]): Promise<string> {
  try {
    for (const key of keys) await removeFile(bucket, key);
    return "";
  } catch (error) {
    console.warn("sparky: a replaced bill's file could not be removed", error);
    return " The file of the bill it replaced could not be removed.";
  }
}

// A concurrent send of the same bytes may have committed its row first: its stored copy must stay.
async function isRecorded(db: D1Database, sha256: string): Promise<boolean> {
  const { results } = await db.prepare("SELECT sha256 FROM uploads WHERE sha256 = ?").bind(sha256).all<{ sha256: string }>();
  return results.length > 0;
}

async function discardBlob(bucket: FileBucket, key: string): Promise<void> {
  if (bucket.delete === undefined) return;
  try {
    await bucket.delete(key);
  } catch (error) {
    console.warn("sparky: the stored upload could not be removed after a database failure", error);
  }
}

async function acceptUpload(request: Request, url: URL, deps: UploadDeps): Promise<Response> {
  const kind = url.searchParams.get("kind");
  if (kind !== "bill" && kind !== "emporia") {
    throw new UploadRefused(400, "bad_kind", "Pick whether the file is an Emporia export or a bill, then upload it again.");
  }
  const name = url.searchParams.get("name") ?? "";
  if (!FILE_NAME_PATTERN.test(name)) {
    throw new UploadRefused(400, "bad_name", "The file name is missing or has characters sparky does not accept. Rename the file and try again.");
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES) throw new UploadRefused(413, "too_large", "The file is over 25 MiB. Split it into smaller files and try again.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new UploadRefused(413, "too_large", "The file is over 25 MiB. Split it into smaller files and try again.");
  if (bytes.byteLength === 0) throw new UploadRefused(400, "empty_file", "The file is empty. Pick a file with data in it.");

  const extension = extensionOf(name);
  let fingerprint = await sha256Hex(bytes);

  let rowCount = 0;
  let detail: string;
  let bill: BillDetails | null = null;
  let parsedRows: Row[] | null = null;
  if (kind === "bill") {
    checkBillType(extension, bytes);
    const details = billDetails(url);
    fingerprint = await sha256Hex(billFingerprintInput(bytes, details));
    await refuseOverlap(deps, details);
    bill = { ...details, ...(await mergeHeldKwh(deps.DB, details)) };
    detail = `Bill for ${details.start} to ${details.end} ingested.`;
  } else {
    const resolution = resolutionOf(url);
    parsedRows = await readExport(extension, bytes, resolution);
    rowCount = parsedRows.length;
    detail = `${rowCount} ${resolution} intervals ingested.`;
  }

  const prior = await deps.DB
    .prepare("SELECT sha256, kind, file_name, bytes, rows, detail, received_at FROM uploads WHERE sha256 = ?")
    .bind(fingerprint)
    .all<UploadRecord>();
  const earlier = prior.results[0];
  const receivedAt = new Date().toISOString();
  const statements: D1Statement[] = [];
  let replacedFiles: string[] = [];
  const ledger = [fingerprint, kind, name, bytes.byteLength, rowCount, detail, receivedAt];
  const insertLedger = "INSERT OR IGNORE INTO uploads (sha256, kind, file_name, bytes, rows, detail, received_at)";
  if (bill !== null) {
    const id = billId(fingerprint);
    const replaced = await replacedBills(deps.DB, bill, id);
    replacedFiles = replaced.files;
    // The insert is conditional, so two uploads at once cannot both take overlapping periods. A blank figure
    // is filled from the row held at the moment of writing.
    const held = (field: string) => `COALESCE(?, (SELECT ${field} FROM bills WHERE period_start = ? AND period_end = ? LIMIT 1))`;
    statements.push(
      deps.DB
        .prepare(
          `INSERT OR REPLACE INTO bills (id, period_start, period_end, amount_cents, file_name, ${KWH_FIELDS.join(", ")})
           SELECT ?, ?, ?, ?, ?, ${KWH_FIELDS.map(held).join(", ")}
           WHERE NOT EXISTS (SELECT 1 FROM bills WHERE ${OVERLAPS})`,
        )
        .bind(id, bill.start, bill.end, bill.amountCents, name, ...KWH_FIELDS.flatMap((field) => [bill[field], bill.start, bill.end]), ...overlapValues(bill)),
      ...replaced.statements,
      deps.DB.prepare(`${insertLedger} SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM bills WHERE id = ?)`).bind(...ledger, id),
    );
  } else {
    if (parsedRows !== null) statements.push(...readingStatements(deps.DB, parsedRows, fingerprint));
    statements.push(deps.DB.prepare(`${insertLedger} VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(...ledger));
  }

  // Written on every send, so sending a bill again restores a file that was lost.
  const key = `uploads/${fingerprint}`;
  await deps.DATA.put(key, bytes);
  try {
    await deps.DB.batch(statements);
    // An overlapping bill that arrived since the check leaves this one unwritten.
    if (bill !== null && !(await isRecorded(deps.DB, fingerprint))) await refuseOverlap(deps, bill);
  } catch (error) {
    if (!(await isRecorded(deps.DB, fingerprint))) await discardBlob(deps.DATA, key);
    throw error;
  }
  const left = await removeReplaced(deps.DATA, replacedFiles);
  // A file sent again counts as a later upload: it wins any tie, and takes its bill's period back. The message
  // is this send's: a zip sent again with the other interval stores that interval's rows.
  if (earlier !== undefined) return respond({ ...earlier, detail: detail + left, status: "ingested", duplicate: true }, 200);
  return respond(
    { sha256: fingerprint, kind, file_name: name, bytes: bytes.byteLength, rows: rowCount, detail: detail + left, received_at: receivedAt, status: "ingested", duplicate: false },
    201,
  );
}

// POST /api/uploads?kind=bill|emporia&name=<file>, body = the file's bytes.
// Bills add start=YYYY-MM-DD, end=YYYY-MM-DD and amount_cents; Emporia exports add resolution=15MIN|1H.
export async function handleUpload(request: Request, url: URL, deps: UploadDeps): Promise<Response> {
  try {
    return await acceptUpload(request, url, deps);
  } catch (error) {
    if (error instanceof UploadRefused) return respond({ error: error.code, detail: error.message }, error.status);
    console.error("sparky: the upload could not be saved", error);
    return respond(
      { error: "upload_failed", detail: "The upload could not be saved. Nothing was changed; try again." },
      500,
    );
  }
}

// GET /api/uploads: the most recent accepted files, newest first.
export async function listUploads(db: D1Database): Promise<Response> {
  const { results } = await db
    .prepare("SELECT sha256, kind, file_name, bytes, rows, detail, received_at FROM uploads ORDER BY received_at DESC LIMIT ?")
    .bind(LIST_LIMIT)
    .all<UploadRecord>();
  return respond({ uploads: results }, 200);
}

// GET /api/ingested[?after=<ISO time>]: stored readings grouped by instant and interval, in the seed's
// column shape, one page at a time. A page holds about INGEST_PAGE_ROWS stored rows; `next` names the
// time to pass as `after` for the following page, or is null on the last page. The bills come with the
// first page. A channel with no stored row for an interval is null, so a single-channel reading never
// turns the other channels into zero.
export async function ingestedData(db: D1Database, after: string | null): Promise<Response> {
  if (after !== null && Number.isNaN(Date.parse(after))) {
    return respond({ error: "bad_cursor", detail: "The page position is not a time. Load the readings again." }, 400);
  }
  const cursor = after === null ? "" : new Date(Date.parse(after)).toISOString();
  const { results: fetched } = await db
    .prepare("SELECT at, channel, kwh, seconds, source_end, source_partial FROM readings WHERE at > ? ORDER BY at, seconds, channel LIMIT ?")
    .bind(cursor, INGEST_PAGE_ROWS)
    .all<ReadingRecord>();
  // The last instant may continue on the next page, so its rows wait for that page.
  const lastAt = fetched.at(-1)?.at;
  const full = fetched.length === INGEST_PAGE_ROWS;
  const rows = full ? fetched.filter((row) => row.at !== lastAt) : fetched;
  const next = full ? (rows.at(-1)?.at ?? lastAt ?? null) : null;

  const readings = columnsOf(rows);

  let bills: BillRecord[] = [];
  if (after === null) {
    const billRows = await db
      .prepare("SELECT id, period_start, period_end, amount_cents, file_name, kwh, peak_kwh, off_peak_kwh, general_kwh FROM bills ORDER BY period_start LIMIT ?")
      .bind(MAX_BILLS_LISTED)
      .all<BillRecord>();
    bills = billRows.results;
  }

  return respond({ readings, bills, next }, 200);
}

/** Stored rows, sorted by time, in the column shape the app merges: one entry per instant and interval. */
export function columnsOf(rows: ReadingRecord[]) {
  type Entry = { at: string; seconds: number; channels: Partial<Record<Channel, ReadingRecord>> };
  const byInterval = new Map<string, Entry>();
  for (const row of rows) {
    if (!isChannel(row.channel)) continue;
    const key = `${row.at}|${row.seconds}`;
    const entry = byInterval.get(key) ?? { at: row.at, seconds: row.seconds, channels: {} };
    entry.channels[row.channel] = row;
    byInterval.set(key, entry);
  }
  const intervals = [...byInterval.values()].sort((a, b) => (a.at === b.at ? a.seconds - b.seconds : a.at < b.at ? -1 : 1));
  const column = <Value>(read: (row: ReadingRecord) => Value) => {
    const of = (channel: Channel) =>
      intervals.map((entry) => {
        const row = entry.channels[channel];
        return row === undefined ? null : read(row);
      });
    return { rest: of("rest"), c1: of("c1"), c2: of("c2"), c3: of("c3") };
  };
  return {
    t: intervals.map((entry) => Date.parse(entry.at) / 1000),
    dur: intervals.map((entry) => entry.seconds),
    kwh: column((row) => row.kwh),
    // A row stored with no export end is the oldest possible source.
    end: column((row) => (row.source_end === "" ? 0 : Date.parse(row.source_end) / 1000)),
    partial: column((row) => row.source_partial === 1),
  };
}

// DELETE /api/bills/<id>: removes a wrong bill and its upload record, so the corrected bill can be sent.
// The file goes first: if it cannot be removed the bill stays and the owner can try again.
export async function deleteBill(id: string, deps: UploadDeps): Promise<Response> {
  const match = /^upload-([0-9a-f]{16})$/.exec(id);
  if (match === null) return respond({ error: "bad_bill", detail: "That bill id is not one sparky stores." }, 400);
  const { results } = await deps.DB.prepare("SELECT id FROM bills WHERE id = ?").bind(id).all<{ id: string }>();
  if (results.length === 0) return respond({ error: "not_found", detail: "That bill is not stored here." }, 404);
  const files = await deps.DB
    .prepare("SELECT sha256 FROM uploads WHERE kind = 'bill' AND substr(sha256, 1, 16) = ?")
    .bind(match[1]!)
    .all<{ sha256: string }>();
  const keys = files.results.map((file) => `uploads/${file.sha256}`);
  const copies = new Map<string, ArrayBuffer>();
  try {
    for (const key of keys) {
      const bytes = await readFile(deps.DATA, key);
      if (bytes !== null) copies.set(key, bytes);
      await removeFile(deps.DATA, key);
    }
  } catch (error) {
    console.error("sparky: a bill's file could not be removed", error);
    return respond({ error: "file_not_removed", detail: "The bill's file could not be removed, so the bill was kept. Try again." }, 502);
  }
  try {
    await deps.DB.batch([
      deps.DB.prepare("DELETE FROM bills WHERE id = ?").bind(id),
      deps.DB.prepare("DELETE FROM uploads WHERE kind = 'bill' AND substr(sha256, 1, 16) = ?").bind(match[1]!),
    ]);
  } catch (error) {
    console.error("sparky: a bill could not be removed from the database", error);
    const restored = await putBack(deps.DATA, copies);
    const detail = restored
      ? "The bill could not be removed, so it and its file were kept. Try again."
      : "The bill could not be removed, and its file could not be put back. Send the bill's file again to restore it.";
    return respond({ error: "bill_not_removed", detail }, 500);
  }
  return respond({ deleted: id }, 200);
}

// A file already missing has nothing to copy; removing it is still allowed.
async function readFile(bucket: FileBucket, key: string): Promise<ArrayBuffer | null> {
  const stored = await bucket.get(key);
  if (stored === null) return null;
  return new Response(stored.body).arrayBuffer();
}

async function putBack(bucket: FileBucket, copies: Map<string, ArrayBuffer>): Promise<boolean> {
  try {
    for (const [key, bytes] of copies) await bucket.put(key, bytes);
    return true;
  } catch (error) {
    console.error("sparky: a bill's file could not be put back after a database failure", error);
    return false;
  }
}

async function removeFile(bucket: FileBucket, key: string): Promise<void> {
  if (bucket.delete === undefined) throw new Error("the file store cannot delete files");
  await bucket.delete(key);
}
