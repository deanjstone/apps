import PostalMime from "postal-mime";
import { ingestEmail } from "./receive";
import { fallbackMessageId, rawFingerprint } from "./rules";

/** One raw MIME object in the old shared inbox, with what the old D1 knew about it. */
export interface LegacyMail {
  /** Old R2 object key, e.g. `messages/<uuid>.eml`. */
  key: string;
  /** Arrival time in epoch milliseconds, from the old D1 `received_at`. */
  receivedAt: number;
  read: boolean;
  trashed: boolean;
}

export interface LegacySource {
  list(): Promise<LegacyMail[]>;
  read(key: string): Promise<ArrayBuffer>;
}

export type ReplayOutcome = "replayed" | "already-present" | "would-replay" | "failed";

export interface ReplayEntry {
  key: string;
  outcome: ReplayOutcome;
  threadId?: number;
  messageId?: number;
  /** Attachments in the raw MIME. */
  attachments?: number;
  /** Mismatches between the raw MIME and what the new D1 holds. */
  problems: string[];
  error?: string;
}

export interface ReplayReport {
  ok: boolean;
  entries: ReplayEntry[];
}

export interface ReplayOptions {
  source: LegacySource;
  /** Only `DB` and `RAW` are used; the replay never touches any other binding. */
  env: Pick<Env, "DB" | "RAW">;
  mailbox: string;
  dryRun?: boolean;
  log?: (line: string) => void;
}

/**
 * Pushes every legacy raw MIME object through the inbound handler into the new
 * D1/R2, oldest first so replies find their parent. Idempotent: the handler
 * dedups on Message-ID (or a content hash when there is none), so a re-run
 * only adds mail that arrived since. It also checks that each message's
 * attachments are all present, which the handler's dedup would otherwise hide
 * if an earlier run died between the message and its attachments.
 */
export async function replayLegacyMail(options: ReplayOptions): Promise<ReplayReport> {
  const { source, env, dryRun = false, log = () => {} } = options;
  const mailbox = options.mailbox.trim().toLowerCase();
  const legacy = [...(await source.list())].sort(
    (a, b) => a.receivedAt - b.receivedAt || a.key.localeCompare(b.key),
  );
  const entries: ReplayEntry[] = [];

  for (const mail of legacy) {
    const entry = await replayOne(mail, { source, env, mailbox, dryRun });
    entries.push(entry);
    log(describe(entry));
  }

  return {
    ok: entries.every((entry) => entry.outcome !== "failed" && entry.problems.length === 0),
    entries,
  };
}

async function replayOne(
  mail: LegacyMail,
  context: { source: LegacySource; env: Pick<Env, "DB" | "RAW">; mailbox: string; dryRun: boolean },
): Promise<ReplayEntry> {
  const { source, env, mailbox, dryRun } = context;
  const entry: ReplayEntry = { key: mail.key, outcome: "failed", problems: [] };
  try {
    const raw = await source.read(mail.key);
    const parsed = await PostalMime.parse(raw);
    entry.attachments = parsed.attachments.length;

    if (dryRun) {
      const messageId = parsed.messageId ?? fallbackMessageId(await rawFingerprint(raw));
      const present = await env.DB.prepare("SELECT id, thread_id FROM messages WHERE message_id = ?")
        .bind(messageId)
        .first<{ id: number; thread_id: number }>();
      entry.outcome = present ? "already-present" : "would-replay";
      if (present) {
        entry.messageId = present.id;
        entry.threadId = present.thread_id;
        entry.problems.push(...(await attachmentProblems(env, present.id, parsed.attachments.length)));
      }
      return entry;
    }

    const result = await ingestEmail(
      rawMessage(raw, mailbox),
      env as Env,
      noopExecutionContext,
      { replay: { receivedAt: new Date(mail.receivedAt).toISOString() } },
    );
    if (result.outcome === "rejected") throw new Error("inbox is not configured");

    entry.threadId = result.threadId;
    entry.messageId = result.messageId;
    entry.outcome = result.outcome === "stored" ? "replayed" : "already-present";
    if (result.outcome === "stored") await carryState(env, result.threadId, mail);
    entry.problems.push(...(await attachmentProblems(env, result.messageId, parsed.attachments.length)));
  } catch (error) {
    entry.outcome = "failed";
    entry.error = error instanceof Error ? error.message : String(error);
  }
  return entry;
}

/** Nothing the replay schedules may outlive the call: ingestEmail only needs `waitUntil`, and here it does nothing. */
const noopExecutionContext: Pick<ExecutionContext, "waitUntil"> = { waitUntil: () => {} };

/** The part of Cloudflare's ForwardableEmailMessage the handler reads, with every outward action refused. */
function rawMessage(raw: ArrayBuffer, mailbox: string): ForwardableEmailMessage {
  const refuse = (what: string) => () => {
    throw new Error(`replay must not ${what}`);
  };
  return {
    from: "",
    to: mailbox,
    raw: new Response(raw).body!,
    rawSize: raw.byteLength,
    canBeForwarded: false,
    headers: new Headers(),
    setReject: (reason: string) => {
      throw new Error(`inbox not configured (rejected: ${reason})`);
    },
    forward: refuse("forward"),
    reply: refuse("reply"),
  };
}

async function carryState(env: Pick<Env, "DB">, threadId: number, mail: LegacyMail): Promise<void> {
  if (!mail.read && !mail.trashed) return;
  await env.DB.prepare(
    `UPDATE threads
     SET is_read = CASE WHEN ? THEN 1 ELSE is_read END,
         status = CASE WHEN ? THEN 'archived' ELSE status END
     WHERE id = ?`,
  )
    .bind(mail.read ? 1 : 0, mail.trashed ? 1 : 0, threadId)
    .run();
}

async function attachmentProblems(
  env: Pick<Env, "DB">,
  messageId: number,
  expected: number,
): Promise<string[]> {
  const row = await env.DB.prepare("SELECT count(*) AS n FROM attachments WHERE message_id = ?")
    .bind(messageId)
    .first<{ n: number }>();
  const found = row?.n ?? 0;
  return found === expected ? [] : [`expected ${expected} attachment(s), found ${found}`];
}

function describe(entry: ReplayEntry): string {
  const where =
    entry.threadId === undefined ? "" : ` thread=${entry.threadId} message=${entry.messageId}`;
  const detail = entry.error ? ` error: ${entry.error}` : "";
  const problems = entry.problems.length > 0 ? ` PROBLEM: ${entry.problems.join("; ")}` : "";
  return `${entry.outcome.padEnd(15)} ${entry.key} attachments=${entry.attachments ?? "?"}${where}${detail}${problems}`;
}
