import PostalMime from "postal-mime";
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

// Native D1/R2 bindings — used by the Worker transport (worker.ts). The
// stdio transport (index.ts) uses a separate implementation reaching the
// same backend via Cloudflare's REST APIs (Stage 3b) instead of these
// Worker-only binding types.
export class WorkerEmailStore implements EmailStore {
  constructor(
    private readonly db: D1Database,
    private readonly bucket: R2Bucket,
  ) {}

  async listEmails(filter: ListFilter): Promise<ListResult> {
    const trashState = filter.trashState ?? false;
    const cursorId = filter.cursor ? Number(filter.cursor) : null;

    const { results } = await this.db
      .prepare(
        `SELECT id, message_id, sender, subject, recipients_json, thread_id, read_state, trash_state, received_at
         FROM messages
         WHERE (?1 IS NULL OR thread_id = ?1)
           AND (?2 IS NULL OR read_state = ?2)
           AND trash_state = ?3
           AND (?4 IS NULL OR id < ?4)
         ORDER BY id DESC
         LIMIT ?5`,
      )
      .bind(
        filter.threadId ?? null,
        boolToInt(filter.readState),
        trashState ? 1 : 0,
        cursorId,
        filter.limit + 1,
      )
      .all<MessageRow>();

    const hasMore = results.length > filter.limit;
    const page = hasMore ? results.slice(0, filter.limit) : results;

    return {
      messages: page.map(toSummary),
      nextCursor: hasMore ? String(page[page.length - 1].id) : null,
    };
  }

  async getEmail(id: number): Promise<MessageDetail | null> {
    const row = await this.db
      .prepare(
        `SELECT id, message_id, sender, subject, recipients_json, thread_id, read_state, trash_state, received_at, r2_key
         FROM messages WHERE id = ?`,
      )
      .bind(id)
      .first<MessageRow>();
    if (!row || !row.r2_key) return null;

    const object = await this.bucket.get(row.r2_key);
    if (!object) return null;

    const raw = await object.arrayBuffer();
    const parsed = await PostalMime.parse(raw);

    const attachments: Attachment[] = parsed.attachments.map((a) => ({
      filename: a.filename,
      mimeType: a.mimeType,
      contentBase64:
        typeof a.content === "string"
          ? a.content
          : bufferToBase64(a.content instanceof ArrayBuffer ? a.content : a.content.buffer as ArrayBuffer),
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

    const { results } = await this.db
      .prepare(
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
      )
      .bind(
        filter.query,
        filter.sender ?? null,
        filter.dateFrom ?? null,
        filter.dateTo ?? null,
        boolToInt(filter.readState),
        trashState ? 1 : 0,
        filter.limit,
      )
      .all<MessageRow>();

    return results.map(toSummary);
  }

  async markRead(id: number): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE messages SET read_state = 1 WHERE id = ?")
      .bind(id)
      .run();
    return result.meta.changes > 0;
  }

  async setTrash(id: number, trashed: boolean): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE messages SET trash_state = ? WHERE id = ?")
      .bind(trashed ? 1 : 0, id)
      .run();
    return result.meta.changes > 0;
  }
}

function bufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
