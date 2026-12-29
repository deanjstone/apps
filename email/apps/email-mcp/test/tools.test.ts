import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SendEmailFn } from "../src/tools.js";
import { createServer } from "../src/tools.js";
import { WorkerEmailStore } from "../src/store.js";

const RAW_MIME = [
  'From: "Alice" <alice@example.com>',
  "To: agents@example.com",
  "Subject: Hello there",
  "Message-ID: <msg1@example.com>",
  "Date: Mon, 10 Aug 2026 00:00:00 +0000",
  'Content-Type: text/plain; charset="utf-8"',
  "",
  "Hello, this is a test message about widgets.",
  "",
].join("\r\n");

interface SeedOptions {
  messageId?: string;
  threadId?: string;
  sender?: string;
  subject?: string;
  body?: string;
  raw?: string;
  readState?: boolean;
  trashState?: boolean;
  receivedAt?: number;
}

async function seedMessage(opts: SeedOptions = {}): Promise<number> {
  const messageId = opts.messageId ?? "<msg1@example.com>";
  const threadId = opts.threadId ?? messageId;
  const sender = opts.sender ?? "alice@example.com";
  const subject = opts.subject ?? "Hello there";
  const body = opts.body ?? "Hello, this is a test message about widgets.";
  const raw = opts.raw ?? RAW_MIME;
  const r2Key = `messages/${crypto.randomUUID()}.eml`;

  await env.MAIL_BUCKET.put(r2Key, raw);

  const result = await env.DB.prepare(
    `INSERT INTO messages
      (message_id, sender, subject, recipients_json, thread_id, read_state, trash_state, received_at, r2_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      messageId,
      sender,
      subject,
      JSON.stringify({ to: [{ name: "", address: "agents@example.com" }], cc: [], bcc: [] }),
      threadId,
      opts.readState ? 1 : 0,
      opts.trashState ? 1 : 0,
      opts.receivedAt ?? Date.now(),
      r2Key,
    )
    .run();

  const id = result.meta.last_row_id;
  await env.DB.prepare("INSERT INTO messages_fts (rowid, subject, body) VALUES (?, ?, ?)")
    .bind(id, subject, body)
    .run();

  return id;
}

async function connectClient(sendEmailFn: SendEmailFn) {
  const store = new WorkerEmailStore(env.DB, env.MAIL_BUCKET);
  const server = createServer(store, sendEmailFn, "shared@example.com");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

function structuredResult<T>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  return result.structuredContent as T;
}

const neverSend: SendEmailFn = () => {
  throw new Error("sendEmailFn should not be called in this test");
};

beforeEach(async () => {
  await env.DB.exec("DELETE FROM messages_fts");
  await env.DB.exec("DELETE FROM messages");
  const objects = await env.MAIL_BUCKET.list();
  await Promise.all(objects.objects.map((o) => env.MAIL_BUCKET.delete(o.key)));
});

describe("tool permission tiers (declared via MCP annotations)", () => {
  it("auto-approved tools are read-only or non-destructive", async () => {
    const client = await connectClient(neverSend);
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

    for (const name of ["list_emails", "get_email", "search_emails"]) {
      expect(byName[name].annotations?.readOnlyHint).toBe(true);
      expect(byName[name].annotations?.destructiveHint).toBe(false);
    }
    expect(byName.mark_read.annotations?.readOnlyHint).toBe(false);
    expect(byName.mark_read.annotations?.destructiveHint).toBe(false);
  });

  it("prompt-required and always-manual tools are marked destructive", async () => {
    const client = await connectClient(neverSend);
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

    for (const name of ["trash_email", "untrash_email", "send_email"]) {
      expect(byName[name].annotations?.destructiveHint).toBe(true);
    }
  });
});

describe("list_emails", () => {
  it("returns correct rows and excludes trash by default", async () => {
    await seedMessage({ messageId: "<a@example.com>" });
    await seedMessage({ messageId: "<b@example.com>", trashState: true });

    const client = await connectClient(neverSend);
    const result = await client.callTool({ name: "list_emails", arguments: { limit: 10 } });
    const data = structuredResult<{ messages: { messageId: string }[] }>(result);

    expect(data.messages).toHaveLength(1);
    expect(data.messages[0].messageId).toBe("<a@example.com>");
  });

  it("filters by thread_id", async () => {
    await seedMessage({ messageId: "<a@example.com>", threadId: "<a@example.com>" });
    await seedMessage({ messageId: "<b@example.com>", threadId: "<other@example.com>" });

    const client = await connectClient(neverSend);
    const result = await client.callTool({
      name: "list_emails",
      arguments: { limit: 10, thread_id: "<a@example.com>" },
    });
    const data = structuredResult<{ messages: { messageId: string }[] }>(result);

    expect(data.messages).toHaveLength(1);
    expect(data.messages[0].messageId).toBe("<a@example.com>");
  });
});

describe("get_email", () => {
  it("returns full metadata plus body extracted from R2", async () => {
    const id = await seedMessage();
    const client = await connectClient(neverSend);
    const result = await client.callTool({ name: "get_email", arguments: { id } });
    const data = structuredResult<{ bodyText: string; sender: string }>(result);

    expect(data.sender).toBe("alice@example.com");
    expect(data.bodyText).toContain("widgets");
  });

  it("returns a not-found message for an unknown id", async () => {
    const client = await connectClient(neverSend);
    const result = await client.callTool({ name: "get_email", arguments: { id: 999 } });
    const content = result.content as { type: string; text: string }[];
    expect(content[0]).toMatchObject({ type: "text", text: expect.stringContaining("No message found") });
  });
});

describe("search_emails", () => {
  it("matches subject and body via FTS5", async () => {
    await seedMessage({ messageId: "<a@example.com>", body: "Hello, this is a test message about widgets." });
    await seedMessage({ messageId: "<b@example.com>", subject: "Unrelated", body: "Nothing to see here." });

    const client = await connectClient(neverSend);
    const result = await client.callTool({ name: "search_emails", arguments: { query: "widgets", limit: 10 } });
    const data = structuredResult<{ results: { messageId: string }[] }>(result);

    expect(data.results).toHaveLength(1);
    expect(data.results[0].messageId).toBe("<a@example.com>");
  });
});

describe("mark_read", () => {
  it("flips read_state without touching R2", async () => {
    const id = await seedMessage();
    const before = await env.MAIL_BUCKET.list();

    const client = await connectClient(neverSend);
    await client.callTool({ name: "mark_read", arguments: { id } });

    const row = await env.DB.prepare("SELECT read_state FROM messages WHERE id = ?").bind(id).first<{ read_state: number }>();
    expect(row?.read_state).toBe(1);

    const after = await env.MAIL_BUCKET.list();
    expect(after.objects.map((o) => o.key)).toEqual(before.objects.map((o) => o.key));
  });
});

describe("trash_email / untrash_email", () => {
  it("flips trash_state without touching R2, and untrash reverses it", async () => {
    const id = await seedMessage();
    const before = await env.MAIL_BUCKET.list();

    const client = await connectClient(neverSend);
    await client.callTool({ name: "trash_email", arguments: { id } });

    let row = await env.DB.prepare("SELECT trash_state FROM messages WHERE id = ?").bind(id).first<{ trash_state: number }>();
    expect(row?.trash_state).toBe(1);

    await client.callTool({ name: "untrash_email", arguments: { id } });
    row = await env.DB.prepare("SELECT trash_state FROM messages WHERE id = ?").bind(id).first<{ trash_state: number }>();
    expect(row?.trash_state).toBe(0);

    const after = await env.MAIL_BUCKET.list();
    expect(after.objects.map((o) => o.key)).toEqual(before.objects.map((o) => o.key));
  });
});

describe("send_email", () => {
  it("calls the outbound send path and returns the delivery result", async () => {
    const sendEmailFn = vi.fn().mockResolvedValue({ delivered: ["human@example.com"], permanent_bounces: [], queued: [] });
    const client = await connectClient(sendEmailFn);

    const result = await client.callTool({
      name: "send_email",
      arguments: { to: "human@example.com", subject: "Hi", body: "Hello" },
    });

    expect(sendEmailFn).toHaveBeenCalledWith(
      expect.objectContaining({ to: "human@example.com", from: "shared@example.com", subject: "Hi", text: "Hello" }),
    );
    const data = structuredResult<{ delivered: string[] }>(result);
    expect(data.delivered).toEqual(["human@example.com"]);
  });

  it("sets In-Reply-To/References when thread_id resolves to a known message", async () => {
    await seedMessage({ messageId: "<parent@example.com>", threadId: "<parent@example.com>" });
    const sendEmailFn = vi.fn().mockResolvedValue({ delivered: [], permanent_bounces: [], queued: [] });
    const client = await connectClient(sendEmailFn);

    await client.callTool({
      name: "send_email",
      arguments: { to: "human@example.com", subject: "Re: Hi", body: "Hello", thread_id: "<parent@example.com>" },
    });

    expect(sendEmailFn).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { "In-Reply-To": "<parent@example.com>", References: "<parent@example.com>" },
      }),
    );
  });

  it("surfaces a thrown error from the outbound path as a tool error, not a silently-swallowed success", async () => {
    const sendEmailFn = vi.fn().mockRejectedValue(new Error("agent-email-mcp: send failed — boom"));
    const client = await connectClient(sendEmailFn);

    const result = await client.callTool({
      name: "send_email",
      arguments: { to: "human@example.com", subject: "Hi", body: "Hello" },
    });

    expect(result.isError).toBe(true);
    const content = result.content as { type: string; text: string }[];
    expect(content[0].text).toContain("send failed");
  });
});
