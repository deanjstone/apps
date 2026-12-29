import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { receiveEmail } from "../src/worker/email/receive.ts";

class SqliteD1Statement {
  constructor(database, sql, args = []) {
    this.database = database;
    this.sql = sql;
    this.args = args;
  }

  bind(...args) {
    return new SqliteD1Statement(this.database, this.sql, args);
  }

  async first() {
    return this.database.prepare(this.sql).get(...this.args) ?? null;
  }

  async all() {
    return { results: this.database.prepare(this.sql).all(...this.args) };
  }

  async run() {
    const result = this.database.prepare(this.sql).run(...this.args);
    return {
      success: true,
      meta: {
        changes: Number(result.changes),
        last_row_id: Number(result.lastInsertRowid),
      },
    };
  }
}

class SqliteD1 {
  constructor(database) {
    this.database = database;
  }

  prepare(sql) {
    return new SqliteD1Statement(this.database, sql);
  }

  async batch(statements) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

class FakeR2 {
  constructor() {
    this.objects = new Map();
  }

  async put(key, value) {
    this.objects.set(key, value);
  }
}

const RAW_MESSAGE = [
  "From: Alice Customer <customer@example.com>",
  "To: agents@example.com",
  "Subject: Test inbound email",
  "Message-ID: <forward-001@example.com>",
  "Date: Thu, 20 Aug 2026 12:00:00 +0000",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Hello, this is a test email.",
].join("\r\n");

function makeFixture(vars = {}) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const filename of readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort()) {
    database.exec(readFileSync(`migrations/${filename}`, "utf8"));
  }
  database.exec(`
    INSERT INTO domains (id, name, status) VALUES (1, 'example.com', 'active');
    INSERT INTO mailboxes (id, address, domain_id) VALUES (1, 'agents@example.com', 1);
  `);
  const env = { DB: new SqliteD1(database), RAW: new FakeR2(), ...vars };
  const ctx = { waitUntil: () => {} };
  return { database, env, ctx };
}

function makeMessage(forward = async () => {}) {
  return {
    from: "customer@example.com",
    to: "agents@example.com",
    raw: RAW_MESSAGE,
    setReject: vi.fn(),
    forward: vi.fn(forward),
  };
}

function storedMessages(database) {
  return database.prepare("SELECT message_id FROM messages").all().map((row) => row.message_id);
}

test("forwards to FORWARD_ADDRESS only after the message is in D1 and R2", async () => {
  const { database, env, ctx } = makeFixture({ FORWARD_ADDRESS: "owner@example.net" });
  let persistedAtForward = null;
  const message = makeMessage(async () => {
    persistedAtForward = {
      messages: storedMessages(database),
      rawKeys: [...env.RAW.objects.keys()].filter((key) => key.startsWith("raw/")),
    };
  });

  await receiveEmail(message, env, ctx);

  assert.equal(message.forward.mock.calls.length, 1);
  assert.deepEqual(message.forward.mock.calls[0], ["owner@example.net"]);
  assert.deepEqual(persistedAtForward.messages, ["<forward-001@example.com>"]);
  assert.equal(persistedAtForward.rawKeys.length, 1);
});

test("a failed forward is logged and does not fail the handler", async () => {
  const { database, env, ctx } = makeFixture({ FORWARD_ADDRESS: "owner@example.net" });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const message = makeMessage(async () => {
    throw new Error("destination address not verified");
  });

  await receiveEmail(message, env, ctx);

  assert.equal(message.forward.mock.calls.length, 1);
  assert.deepEqual(storedMessages(database), ["<forward-001@example.com>"]);
  assert.equal(errors.mock.calls.length, 1);
  assert.match(String(errors.mock.calls[0][0]), /forward to owner@example\.net failed/);
});

test("skips forwarding when FORWARD_ADDRESS is unset", async () => {
  const { database, env, ctx } = makeFixture();
  const message = makeMessage();

  await receiveEmail(message, env, ctx);

  assert.equal(message.forward.mock.calls.length, 0);
  assert.deepEqual(storedMessages(database), ["<forward-001@example.com>"]);
});

test("a redelivered duplicate is not forwarded a second time", async () => {
  const { env, ctx } = makeFixture({ FORWARD_ADDRESS: "owner@example.net" });
  await receiveEmail(makeMessage(), env, ctx);
  const redelivery = makeMessage();

  await receiveEmail(redelivery, env, ctx);

  assert.equal(redelivery.forward.mock.calls.length, 0);
});

test("mail to an unconfigured inbox is rejected, not forwarded", async () => {
  const { env, ctx } = makeFixture({ FORWARD_ADDRESS: "owner@example.net" });
  const message = { ...makeMessage(), to: "nobody@example.com" };

  await receiveEmail(message, env, ctx);

  assert.equal(message.setReject.mock.calls.length, 1);
  assert.equal(message.forward.mock.calls.length, 0);
});

// Characterization (argus/710): a self-send's inbound copy carries the Message-ID that
// send_email stored on the outbound row, so the handler treats it as a duplicate. It adds no
// inbound row and does not forward. Mail from another address is unaffected.
test("an inbound copy of our own outbound message is a duplicate: no inbound row, no forward", async () => {
  const { database, env, ctx } = makeFixture({ FORWARD_ADDRESS: "owner@example.net" });
  database.exec(`
    INSERT INTO threads (id, mailbox_id, subject, normalized_subject, snippet, message_count, last_message_at)
      VALUES (1, 1, 'Test inbound email', 'test inbound email', '', 1, '2026-08-20T12:00:00.000Z');
    INSERT INTO messages (thread_id, message_id, direction, sent_by, from_address, subject)
      VALUES (1, '<forward-001@example.com>', 'outbound', 'agent', 'agents@example.com', 'Test inbound email');
  `);
  const message = makeMessage();

  await receiveEmail(message, env, ctx);

  const directions = database.prepare("SELECT direction FROM messages").all().map((row) => row.direction);
  assert.deepEqual(directions, ["outbound"]);
  assert.equal(message.forward.mock.calls.length, 0);
});
