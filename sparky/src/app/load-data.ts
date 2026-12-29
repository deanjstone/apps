import { billLinesProblem } from "../domain/bill-lines.ts";
import { mergeReadings, type IngestedReadings } from "../domain/ingest.ts";
import { dayToIso, isoToDay } from "../domain/time.ts";
import { CHANNELS, type Bill, type BillLine, type Readings } from "../domain/types.ts";

/** A bill the owner uploaded, as /api/ingested lists it. Its amount is in cents. */
export interface UploadedBill {
  id: string;
  period_start: string;
  period_end: string;
  amount_cents: number;
  file_name: string | null;
  /** Billed kWh as typed in from the bill; null or absent where nothing was entered. */
  kwh?: number | null;
  peak_kwh?: number | null;
  off_peak_kwh?: number | null;
  general_kwh?: number | null;
}

/** What the uploaded readings add to the seed: readings and bills, nothing uploaded, or a failure to say so. */
export type IngestedLoad =
  | { kind: "readings"; readings: IngestedReadings; bills: UploadedBill[] }
  | { kind: "none" }
  | { kind: "error"; message: string };

/** One page of /api/ingested. `next` is the `after` value of the following page, or null on the last. */
export interface IngestedPage {
  readings: IngestedReadings;
  bills: UploadedBill[];
  next: string | null;
}

/** Reads every page of the uploaded readings and bills in order, through `fetchPage`. */
export const collectPages = async (
  fetchPage: (after: string | null) => Promise<IngestedPage>,
): Promise<{ readings: IngestedReadings; bills: UploadedBill[] }> => {
  const collected: IngestedReadings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } };
  const bills: UploadedBill[] = [];
  const end: NonNullable<IngestedReadings["end"]> = { rest: [], c1: [], c2: [], c3: [] };
  const partial: NonNullable<IngestedReadings["partial"]> = { rest: [], c1: [], c2: [], c3: [] };
  let after: string | null = null;
  do {
    const page: IngestedPage = await fetchPage(after);
    collected.t.push(...page.readings.t);
    collected.dur.push(...page.readings.dur);
    for (const channel of CHANNELS) {
      collected.kwh[channel].push(...page.readings.kwh[channel]);
      end[channel].push(...(page.readings.end?.[channel] ?? page.readings.t.map(() => null)));
      partial[channel].push(...(page.readings.partial?.[channel] ?? page.readings.t.map(() => null)));
    }
    bills.push(...page.bills);
    after = page.next;
  } while (after !== null);
  return { readings: { ...collected, end, partial }, bills };
};

const LINE_FIELDS = [
  ["general", "general_kwh"],
  ["peak", "peak_kwh"],
  ["off-peak", "off_peak_kwh"],
] as const;

/**
 * An uploaded bill as a Bill the screens show. Its figures are only what was typed in from the bill: billed
 * usage is never worked out from the monitor. The cost per day is the amount over its days.
 */
export const billFromUpload = (upload: UploadedBill): Bill => {
  const start = isoToDay(upload.period_start);
  const end = isoToDay(upload.period_end);
  const amountDue = upload.amount_cents / 100;
  const lines: BillLine[] = [];
  for (const [kind, field] of LINE_FIELDS) {
    const kwh = upload[field];
    if (typeof kwh === "number") lines.push({ kind, kwh });
  }
  const bill: Bill = {
    id: upload.id,
    start,
    end,
    amountDue,
    kwh: upload.kwh ?? null,
    kwhPerDayLastYear: null,
    costPerDay: amountDue / (end - start + 1),
    credits: null,
    creditsSource: null,
    source: upload.file_name ?? `bill ${dayToIso(start)} to ${dayToIso(end)}`,
  };
  if (lines.length > 0) bill.lines = lines;
  return bill;
};

/**
 * An upload for a period already held replaces that bill. Figures the upload does not carry (billed kWh and
 * lines, last year's usage, credits) stay as the held bill printed them.
 */
const replaceHeld = (held: Bill, upload: Bill): Bill => {
  const bill: Bill = {
    ...held,
    id: upload.id,
    amountDue: upload.amountDue,
    costPerDay: upload.amountDue === held.amountDue ? held.costPerDay : upload.costPerDay,
    source: upload.source,
    kwh: upload.kwh ?? held.kwh,
  };
  // Held lines add up to the held total only, so a newly typed total drops them.
  const lines = upload.lines ?? (upload.kwh === null ? held.lines : undefined);
  if (lines === undefined) delete bill.lines;
  else bill.lines = lines;
  // Lines typed without a total may not be all of them: a held total they disagree with is not shown beside them.
  if (billLinesProblem(bill) !== null) {
    bill.estimateKwh = bill.kwh;
    bill.kwh = null;
  }
  return bill;
};

/**
 * The data the app shows. Uploads laid over the seed when they loaded; when they did not, the stored
 * dataset stays on screen and `notice` says the uploads could not be loaded.
 */
export const combineSeedWithUploads = <Seed extends { readings: Readings; bills: Bill[] }>(
  seed: Seed,
  ingested: IngestedLoad,
): { data: Seed; notice: string | null } => {
  if (ingested.kind === "readings") {
    const readings = mergeReadings(seed.readings, ingested.readings);
    const bills = [...seed.bills];
    for (const upload of ingested.bills.map(billFromUpload)) {
      const same = bills.findIndex((held) => held.start === upload.start && held.end === upload.end);
      if (same === -1) bills.push(upload);
      else bills[same] = replaceHeld(bills[same]!, upload);
    }
    return { data: { ...seed, readings, bills }, notice: null };
  }
  if (ingested.kind === "error") return { data: seed, notice: ingested.message };
  return { data: seed, notice: null };
};
