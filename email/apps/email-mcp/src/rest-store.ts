import PostalMime from "postal-mime";
import type { S3Client } from "@aws-sdk/client-s3";
import { d1Query, type D1RestConfig } from "./d1-rest-client.js";
import { createR2Client, getR2ObjectText, type R2RestConfig } from "./r2-rest-client.js";
import type { Attachment, EmailStore, ListFilter, ListResult, MessageDetail, MessageSummary, SearchFilter } from "./types.js";

interface MessageRow {
  id: number;
  message_id: string | null;
  sender: string;
  subject: string;
  recipients_json: string;
  thread_id: string;
  read_state: number;
  trash_state: number;
  received_at: number;
  r2_key?: string;
}

function toSummary(row: MessageRow): MessageSummary {
  return {
    id: row.id,
    messageId: row.message_id,
    sender: row.sender,
    subject: row.subject,
    recipientsJson: row.recipients_json,
    threadId: row.thread_id,
    readState: row.read_state === 1,
    trashState: row.trash_state === 1,
    receivedAt: row.received_at,
  };
}

function boolToInt(value: boolean | undefined): number | null {
  return value === undefined ? null : value ? 1 : 0;
}

export interface RestEmailStoreConfig {
  d1: D1RestConfig;
  r2: R2RestConfig;
}

// Stdio transport's storage backend — reaches the same D1 database/R2
// bucket the Worker transport's WorkerEmailStore accesses via native
// bindings, but through Cloudflare's REST APIs instead (D1 REST Query API,
// R2 S3-compatible API). Query logic is intentionally identical to
// WorkerEmailStore's — same SQL, same filters, same defaults — only the
// transport differs.
//
// Not exercisable against real D1/R2 until Stage 4 provisions the actual
// database/bucket and credentials; tests here cover request-shape and
// response-parsing against a mocked fetch/S3 client, not true end-to-end
// behavior. Re-verify param typing (D1's REST API docs type `params` as
// `array<string>`; this sends native JS types — numbers, booleans-as-0/1,
// null — matching the Workers binding's own bind() contract) against the
// real endpoint once it's live.
export class RestEmailStore implements EmailStore {
  private readonly r2Client: S3Client;

  constructor(private readonly config: RestEmailStoreConfig) {
    this.r2Client = createR2Client(config.r2);
  }

  async listEmails(filter: ListFilter): Promise<ListResult> {
    const trashState = filter.trashState ?? false;
    const cursorId = filter.cursor ? Number(filter.cursor) : null;

    const { results } = await d1Query<MessageRow>(
      this.config.d1,
      `SELECT id, message_id, sender, subject, recipients_json, thread_id, read_state, trash_state, received_at
       FROM messages
       WHERE (?1 IS NULL OR thread_id = ?1)
         AND (?2 IS NULL OR read_state = ?2)
         AND trash_state = ?3
         AND (?4 IS NULL OR id < ?4)
       ORDER BY id DESC
       LIMIT ?5`,
      [filter.threadId ?? null, boolToInt(filter.readState), trashState ? 1 : 0, cursorId, filter.limit + 1],
    );

    const hasMore = results.length > filter.limit;
    const page = hasMore ? results.slice(0, filter.limit) : results;

    return {
      messages: page.map(toSummary),
      nextCursor: hasMore ? String(page[page.length - 1].id) : null,
    };
  }

  async getEmail(id: number): Promise<MessageDetail | null> {
    const { results } = await d1Query<MessageRow>(
      this.config.d1,
      `SELECT id, message_id, sender, subject, recipients_json, thread_id, read_state, trash_state, received_at, r2_key
       FROM messages WHERE id = ?1`,
      [id],
    );
    const row = results[0];
    if (!row || !row.r2_key) return null;

    const raw = await getR2ObjectText(this.r2Client, this.config.r2.bucketName, row.r2_key);
    if (raw === null) return null;

    const parsed = await PostalMime.parse(raw);

    const attachments: Attachment[] = parsed.attachments.map((a) => ({
      filename: a.filename,
      mimeType: a.mimeType,
      contentBase64: typeof a.content === "string" ? a.content : bufferToBase64(a.content),
    }));

    return {
      ...toSummary(row),
      bodyText: parsed.text ?? "",
      bodyHtml: parsed.html ?? null,
      attachments,
    };
  }

  async searchEmails(filter: SearchFilter): Promise<MessageSummary[]> {
    const trashState = filter.trashState ?? false;

    const { results } = await d1Query<MessageRow>(
      this.config.d1,
      `SELECT m.id, m.message_id, m.sender, m.subject, m.recipients_json, m.thread_id, m.read_state, m.trash_state, m.received_at
       FROM messages_fts f
       JOIN messages m ON m.id = f.rowid
       WHERE messages_fts MATCH ?1
         AND (?2 IS NULL OR m.sender = ?2)
         AND (?3 IS NULL OR m.received_at >= ?3)
         AND (?4 IS NULL OR m.received_at <= ?4)
         AND (?5 IS NULL OR m.read_state = ?5)
         AND m.trash_state = ?6
       ORDER BY m.id DESC
       LIMIT ?7`,
      [
        filter.query,
        filter.sender ?? null,
        filter.dateFrom ?? null,
        filter.dateTo ?? null,
        boolToInt(filter.readState),
        trashState ? 1 : 0,
        filter.limit,
      ],
    );

    return results.map(toSummary);
  }

  async markRead(id: number): Promise<boolean> {
    const { changes } = await d1Query(this.config.d1, "UPDATE messages SET read_state = 1 WHERE id = ?1", [id]);
    return changes > 0;
  }

  async setTrash(id: number, trashed: boolean): Promise<boolean> {
    const { changes } = await d1Query(this.config.d1, "UPDATE messages SET trash_state = ?1 WHERE id = ?2", [
      trashed ? 1 : 0,
      id,
    ]);
    return changes > 0;
  }
}

function bufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Buffer.from(bytes).toString("base64");
}
