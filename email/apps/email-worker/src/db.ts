import type { Address } from "postal-mime";
import type { ParsedEmail } from "./mime.js";

export interface RecipientsJson {
  to: Address[];
  cc: Address[];
  bcc: Address[];
}

export interface InsertMessageInput {
  parsed: ParsedEmail;
  threadId: string;
  r2Key: string;
  receivedAt: number;
}

// Two sequential inserts rather than a single db.batch() call: the second
// insert (messages_fts) needs the first insert's generated rowid, which
// isn't known ahead of time. A crash between the two would leave an orphan
// messages row with no matching FTS entry — acceptable for v1 (the spec
// doesn't require transactional guarantees here), but worth knowing if this
// ever needs tightening later.
export async function insertMessage(db: D1Database, input: InsertMessageInput): Promise<number> {
  const { parsed, threadId, r2Key, receivedAt } = input;
  const recipients: RecipientsJson = { to: parsed.to, cc: parsed.cc, bcc: parsed.bcc };

  const result = await db
    .prepare(
      `INSERT INTO messages
        (message_id, sender, subject, recipients_json, thread_id, in_reply_to, references_header, received_at, r2_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      parsed.messageId,
      parsed.sender,
      parsed.subject,
      JSON.stringify(recipients),
      threadId,
      parsed.inReplyTo,
      parsed.references.join(" ") || null,
      receivedAt,
      r2Key,
    )
    .run();

  const id = result.meta.last_row_id;

  await db
    .prepare("INSERT INTO messages_fts (rowid, subject, body) VALUES (?, ?, ?)")
    .bind(id, parsed.subject, parsed.bodyText)
    .run();

  return id;
}
