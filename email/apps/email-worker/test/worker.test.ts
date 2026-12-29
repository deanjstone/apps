import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/worker.js";
import {
  ATTACHMENT_MESSAGE,
  fakeEmailMessage,
  type ForwardRecorder,
  REPLY_MESSAGE,
  SIMPLE_MESSAGE,
} from "./fixtures.js";

async function runEmail(raw: string, recorder?: ForwardRecorder, overrides?: Partial<Env>) {
  const ctx = createExecutionContext();
  await worker.email(fakeEmailMessage(raw, recorder), { ...env, ...overrides }, ctx);
  await waitOnExecutionContext(ctx);
}

interface MessageRow {
  id: number;
  message_id: string | null;
  sender: string;
  subject: string;
  recipients_json: string;
  thread_id: string;
  read_state: number;
  trash_state: number;
  r2_key: string;
}

async function getMessage(messageId: string): Promise<MessageRow> {
  const row = await env.DB.prepare("SELECT * FROM messages WHERE message_id = ?")
    .bind(messageId)
    .first<MessageRow>();
  if (!row) throw new Error(`no row for message_id ${messageId}`);
  return row;
}

beforeEach(async () => {
  // Storage is isolated per test file by default in vitest-pool-workers, but
  // not per test within a file — clear both stores so tests don't leak into
  // each other via shared thread_id/message_id matches.
  await env.DB.exec("DELETE FROM messages_fts");
  await env.DB.exec("DELETE FROM messages");
  const objects = await env.MAIL_BUCKET.list();
  await Promise.all(objects.objects.map((obj) => env.MAIL_BUCKET.delete(obj.key)));
});

describe("email()", () => {
  it("writes the raw MIME to R2 and a matching metadata row to D1", async () => {
    await runEmail(SIMPLE_MESSAGE);

    const row = await getMessage("<msg1@example.com>");
    expect(row.sender).toBe("alice@example.com");
    expect(row.subject).toBe("Hello there");
    expect(row.thread_id).toBe("<msg1@example.com>");
    expect(row.read_state).toBe(0);
    expect(row.trash_state).toBe(0);

    const recipients = JSON.parse(row.recipients_json);
    expect(recipients.to).toEqual([{ name: "", address: "agents@example.com" }]);

    const object = await env.MAIL_BUCKET.get(row.r2_key);
    expect(object).not.toBeNull();
    const stored = await object!.text();
    expect(stored).toBe(SIMPLE_MESSAGE);
  });

  it("groups a reply under its parent's thread_id via In-Reply-To", async () => {
    await runEmail(SIMPLE_MESSAGE);
    await runEmail(REPLY_MESSAGE);

    const parent = await getMessage("<msg1@example.com>");
    const reply = await getMessage("<msg2@example.com>");

    expect(reply.thread_id).toBe(parent.thread_id);
    expect(reply.thread_id).toBe("<msg1@example.com>");
  });

  it("writes a matchable FTS5 entry for the subject and body", async () => {
    await runEmail(SIMPLE_MESSAGE);
    const row = await getMessage("<msg1@example.com>");

    const match = await env.DB.prepare(
      "SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?",
    )
      .bind("test")
      .first<{ rowid: number }>();

    expect(match).not.toBeNull();
    expect(match!.rowid).toBe(row.id);
  });

  it("handles a message with an attachment without breaking the write path", async () => {
    await runEmail(ATTACHMENT_MESSAGE);

    const row = await getMessage("<msg3@example.com>");
    expect(row.subject).toBe("With attachment");

    const object = await env.MAIL_BUCKET.get(row.r2_key);
    expect(object).not.toBeNull();
    const stored = await object!.text();
    expect(stored).toContain("aGVsbG8gd29ybGQ=");
  });
});

describe("email() forwarding", () => {
  it("forwards the message to FORWARD_ADDRESS after persisting it", async () => {
    const recorder: ForwardRecorder = { calls: [] };
    await runEmail(SIMPLE_MESSAGE, recorder);

    expect(recorder.calls).toEqual([env.FORWARD_ADDRESS]);
    // Persistence still happened — forwarding is additive, not a replacement.
    const row = await getMessage("<msg1@example.com>");
    expect(row.sender).toBe("alice@example.com");
  });

  it("does not forward when FORWARD_ADDRESS is unset", async () => {
    const recorder: ForwardRecorder = { calls: [] };
    await runEmail(SIMPLE_MESSAGE, recorder, { FORWARD_ADDRESS: undefined });

    expect(recorder.calls).toEqual([]);
    await getMessage("<msg1@example.com>");
  });

  it("keeps the message when forwarding fails", async () => {
    const recorder: ForwardRecorder = { calls: [], fail: true };
    // A rejected forward must not reject email() — Cloudflare would retry
    // delivery and we would insert the same message twice.
    await expect(runEmail(SIMPLE_MESSAGE, recorder)).resolves.toBeUndefined();

    const row = await getMessage("<msg1@example.com>");
    expect(row.subject).toBe("Hello there");
  });
});
