import { test, vi, beforeEach } from "vitest";
import assert from "node:assert/strict";
import { replayLegacyMail } from "../src/worker/email/replay.ts";
import { ensureInbox } from "../src/worker/inbox/register.ts";
import { FakeR2, SqliteD1, migratedDatabase } from "./support/sqlite-d1.mjs";

const MAILBOX = "agents@example.com";
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2026-09-01T10:00:00.000Z");

function plain({ id, subject, from = "alice@example.com", inReplyTo, body = "Hello there." }) {
  return [
    `From: Alice <${from}>`,
    `To: ${MAILBOX}`,
    `Subject: ${subject}`,
    ...(id ? [`Message-ID: <${id}>`] : []),
    ...(inReplyTo ? [`In-Reply-To: <${inReplyTo}>`, `References: <${inReplyTo}>`] : []),
    "Date: Tue, 01 Sep 2026 10:00:00 +0000",
    "Content-Type: text/plain; charset=utf-8",
    "",
    body,
  ].join("\r\n");
}

function withAttachment({ id, subject }) {
  const boundary = "BOUNDARY-1";
  return [
    "From: Forms <forms@example.com>",
    `To: ${MAILBOX}`,
    `Subject: ${subject}`,
    `Message-ID: <${id}>`,
    "Date: Tue, 01 Sep 2026 10:00:00 +0000",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "See attached.",
    `--${boundary}`,
    'Content-Type: application/pdf; name="report.pdf"',
    'Content-Disposition: attachment; filename="report.pdf"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from("%PDF-1.4 fake report").toString("base64"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

const encode = (text) => new TextEncoder().encode(text).buffer;

/** A legacy source over an in-memory object map, standing in for old D1 + old R2. */
function makeSource(initial = []) {
  const items = new Map();
  const source = {
    reads: [],
    add(key, raw, { receivedAt, read = false, trashed = false } = {}) {
      items.set(key, { raw: encode(raw), receivedAt, read, trashed });
    },
    async list() {
      return [...items].map(([key, item]) => ({
        key,
        receivedAt: item.receivedAt,
        read: item.read,
        trashed: item.trashed,
      }));
    },
    async read(key) {
      source.reads.push(key);
      const item = items.get(key);
      if (!item) throw new Error(`no such legacy object: ${key}`);
      return item.raw;
    },
  };
  for (const [key, raw, meta] of initial) source.add(key, raw, meta);
  return source;
}

let database;
let env;

async function freshEnv() {
  database = migratedDatabase();
  env = { DB: new SqliteD1(database), RAW: new FakeR2() };
  await ensureInbox(env.DB, MAILBOX);
}

const rows = (sql, ...args) => database.prepare(sql).all(...args);
const count = (table) => rows(`SELECT count(*) AS n FROM ${table}`)[0].n;

beforeEach(freshEnv);

test("replays every legacy message with its original arrival time, oldest first", async () => {
  const source = makeSource([
    ["messages/b.eml", plain({ id: "b@x", subject: "Second" }), { receivedAt: T0 + DAY }],
    ["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }],
  ]);

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(report.ok, true);
  assert.deepEqual(report.entries.map((entry) => [entry.key, entry.outcome]), [
    ["messages/a.eml", "replayed"],
    ["messages/b.eml", "replayed"],
  ]);
  const stored = rows("SELECT message_id, created_at, raw_key FROM messages ORDER BY id");
  assert.deepEqual(stored.map((row) => [row.message_id, row.created_at]), [
    ["<a@x>", "2026-09-01T10:00:00.000Z"],
    ["<b@x>", "2026-09-02T10:00:00.000Z"],
  ]);
  const threads = rows("SELECT subject, last_message_at FROM threads ORDER BY id");
  assert.deepEqual(threads.map((row) => row.last_message_at), [
    "2026-09-01T10:00:00.000Z",
    "2026-09-02T10:00:00.000Z",
  ]);
  for (const row of stored) assert.ok(env.RAW.objects.has(row.raw_key));
});

test("a second run replays nothing and writes nothing", async () => {
  const source = makeSource([
    ["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }],
    ["messages/c.eml", withAttachment({ id: "c@x", subject: "Report" }), { receivedAt: T0 + DAY }],
  ]);
  await replayLegacyMail({ source, env, mailbox: MAILBOX });
  const r2Keys = [...env.RAW.objects.keys()].sort();
  const before = { messages: count("messages"), threads: count("threads"), attachments: count("attachments") };

  const again = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(again.ok, true);
  assert.deepEqual(again.entries.map((entry) => entry.outcome), ["already-present", "already-present"]);
  assert.deepEqual(
    { messages: count("messages"), threads: count("threads"), attachments: count("attachments") },
    before,
  );
  assert.deepEqual([...env.RAW.objects.keys()].sort(), r2Keys);
});

test("tops up only the mail that arrived after the previous run", async () => {
  const source = makeSource([["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }]]);
  await replayLegacyMail({ source, env, mailbox: MAILBOX });
  source.add("messages/d.eml", plain({ id: "d@x", subject: "Late" }), { receivedAt: T0 + 5 * DAY });

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.deepEqual(report.entries.map((entry) => entry.outcome), ["already-present", "replayed"]);
  assert.equal(count("messages"), 2);
});

test("a reply joins its thread by headers, however old the original is", async () => {
  const source = makeSource([
    ["messages/a.eml", plain({ id: "a@x", subject: "Question" }), { receivedAt: T0 }],
    ["messages/b.eml", plain({ id: "b@x", subject: "Re: Question", inReplyTo: "a@x" }), { receivedAt: T0 + 30 * DAY }],
    ["messages/z.eml", plain({ id: "z@x", subject: "Unrelated" }), { receivedAt: T0 + 31 * DAY }],
  ]);

  await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(count("threads"), 2);
  const joined = rows("SELECT message_count FROM threads WHERE subject = 'Question'")[0];
  assert.equal(joined.message_count, 2);
  const [a, b] = rows("SELECT thread_id FROM messages WHERE message_id IN ('<a@x>', '<b@x>') ORDER BY id");
  assert.equal(a.thread_id, b.thread_id);
});

test("a header-less reply joins by subject within two days of the original's arrival, not of today", async () => {
  const source = makeSource([
    ["messages/a.eml", plain({ id: "a@x", subject: "Invoice" }), { receivedAt: T0 }],
    ["messages/b.eml", plain({ id: "b@x", subject: "Re: Invoice" }), { receivedAt: T0 + DAY }],
    ["messages/c.eml", plain({ id: "c@x", subject: "Re: Invoice" }), { receivedAt: T0 + 20 * DAY }],
  ]);

  await replayLegacyMail({ source, env, mailbox: MAILBOX });

  const threads = rows("SELECT message_count FROM threads ORDER BY id").map((row) => row.message_count);
  assert.deepEqual(threads, [2, 1]);
});

test("attachments are stored in R2 and recorded against their message", async () => {
  const source = makeSource([
    ["messages/c.eml", withAttachment({ id: "c@x", subject: "Report" }), { receivedAt: T0 }],
  ]);

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(report.ok, true);
  assert.equal(report.entries[0].attachments, 1);
  const [attachment] = rows("SELECT filename, content_type, size, r2_key FROM attachments");
  assert.equal(attachment.filename, "report.pdf");
  assert.equal(attachment.content_type, "application/pdf");
  assert.equal(attachment.size, "%PDF-1.4 fake report".length);
  assert.ok(env.RAW.objects.has(attachment.r2_key));
});

test("a message whose attachments never landed is reported, not silently skipped", async () => {
  const source = makeSource([
    ["messages/c.eml", withAttachment({ id: "c@x", subject: "Report" }), { receivedAt: T0 }],
  ]);
  await replayLegacyMail({ source, env, mailbox: MAILBOX });
  database.exec("DELETE FROM attachments");

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(report.ok, false);
  assert.equal(report.entries[0].outcome, "already-present");
  assert.match(report.entries[0].problems.join(" "), /expected 1 attachment\(s\), found 0/);
});

test("a message without a Message-ID replays once, keyed by its content", async () => {
  const source = makeSource([["messages/n.eml", plain({ subject: "No id" }), { receivedAt: T0 }]]);

  await replayLegacyMail({ source, env, mailbox: MAILBOX });
  const again = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(count("messages"), 1);
  assert.equal(again.entries[0].outcome, "already-present");
  assert.match(rows("SELECT message_id FROM messages")[0].message_id, /^<raw-[0-9a-f]{64}@argus-email\.invalid>$/);
});

test("carries read and trashed state across", async () => {
  const source = makeSource([
    ["messages/r.eml", plain({ id: "r@x", subject: "Read" }), { receivedAt: T0, read: true }],
    ["messages/t.eml", plain({ id: "t@x", subject: "Trashed" }), { receivedAt: T0 + DAY, read: true, trashed: true }],
    ["messages/u.eml", plain({ id: "u@x", subject: "Unread" }), { receivedAt: T0 + 2 * DAY }],
  ]);

  await replayLegacyMail({ source, env, mailbox: MAILBOX });

  const bySubject = Object.fromEntries(
    rows("SELECT subject, is_read, status FROM threads").map((row) => [row.subject, row]),
  );
  assert.deepEqual([bySubject.Read.is_read, bySubject.Read.status], [1, "open"]);
  assert.deepEqual([bySubject.Trashed.is_read, bySubject.Trashed.status], [1, "archived"]);
  assert.deepEqual([bySubject.Unread.is_read, bySubject.Unread.status], [0, "open"]);
});

test("replay never forwards, notifies, labels or drafts", async () => {
  database.exec(`
    UPDATE mailboxes SET agent_mode = 'draft';
    UPDATE global_settings SET browser_notifications_enabled = 1;
    INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES ('https://push.example/1', 'p', 'a');
    INSERT INTO labels (mailbox_id, name, condition) VALUES (1, 'Invoices', 'is an invoice');
  `);
  const seenSql = [];
  const db = new SqliteD1(database);
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    seenSql.push(sql);
    return prepare(sql);
  };
  const draftQueue = { send: vi.fn() };
  const ai = { run: vi.fn() };
  const replayEnv = {
    DB: db,
    RAW: env.RAW,
    FORWARD_ADDRESS: "owner@example.net",
    VAPID_PUBLIC_KEY: "k",
    VAPID_PRIVATE_JWK: "{}",
    VAPID_SUBJECT: "mailto:owner@example.net",
    DRAFT_QUEUE: draftQueue,
    AI: ai,
  };
  const source = makeSource([["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }]]);

  const report = await replayLegacyMail({ source, env: replayEnv, mailbox: MAILBOX });
  await replayLegacyMail({ source, env: replayEnv, mailbox: MAILBOX });

  assert.equal(report.ok, true);
  assert.equal(count("messages"), 1);
  assert.deepEqual(
    seenSql.filter((sql) => /global_settings|push_subscriptions|labels|draft_runs/.test(sql)),
    [],
  );
  assert.equal(draftQueue.send.mock.calls.length, 0);
  assert.equal(ai.run.mock.calls.length, 0);
});

test("--dry-run reports the plan and writes nothing", async () => {
  const source = makeSource([
    ["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }],
    ["messages/b.eml", plain({ id: "b@x", subject: "Second" }), { receivedAt: T0 + DAY }],
  ]);
  await replayLegacyMail({
    source: makeSource([["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }]]),
    env,
    mailbox: MAILBOX,
  });
  const r2Keys = [...env.RAW.objects.keys()].sort();

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX, dryRun: true });

  assert.deepEqual(report.entries.map((entry) => entry.outcome), ["already-present", "would-replay"]);
  assert.equal(count("messages"), 1);
  assert.deepEqual([...env.RAW.objects.keys()].sort(), r2Keys);
});

test("one unreadable object fails alone; the rest still replay", async () => {
  const source = makeSource([
    ["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }],
    ["messages/b.eml", plain({ id: "b@x", subject: "Second" }), { receivedAt: T0 + DAY }],
  ]);
  const read = source.read;
  source.read = async (key) => {
    if (key === "messages/a.eml") throw new Error("R2 get failed");
    return read(key);
  };

  const report = await replayLegacyMail({ source, env, mailbox: MAILBOX });

  assert.equal(report.ok, false);
  assert.deepEqual(report.entries.map((entry) => entry.outcome), ["failed", "replayed"]);
  assert.match(report.entries[0].error, /R2 get failed/);
  assert.equal(count("messages"), 1);
});

test("an unregistered inbox is a failure, never a silent drop", async () => {
  const source = makeSource([["messages/a.eml", plain({ id: "a@x", subject: "First" }), { receivedAt: T0 }]]);

  const report = await replayLegacyMail({ source, env, mailbox: "nobody@example.com" });

  assert.equal(report.ok, false);
  assert.equal(report.entries[0].outcome, "failed");
  assert.match(report.entries[0].error, /not configured/i);
  assert.equal(count("messages"), 0);
});

test("ensureInbox registers the domain and inbox once and leaves settings alone", async () => {
  const fresh = migratedDatabase();
  const db = new SqliteD1(fresh);

  const first = await ensureInbox(db, "Agents@example.com");
  fresh.exec("UPDATE mailboxes SET agent_mode = 'draft', display_name = 'Agents'");
  const second = await ensureInbox(db, MAILBOX);

  assert.deepEqual(first.created, { domain: true, activated: false, mailbox: true });
  assert.deepEqual(second.created, { domain: false, activated: false, mailbox: false });
  assert.equal(second.mailboxId, first.mailboxId);
  const mailbox = fresh.prepare("SELECT address, agent_mode, display_name FROM mailboxes").all();
  assert.deepEqual(mailbox.map((row) => [row.address, row.agent_mode, row.display_name]), [[MAILBOX, "draft", "Agents"]]);
  const domain = fresh.prepare("SELECT name, status, activated_at FROM domains").all();
  assert.equal(domain.length, 1);
  assert.equal(domain[0].status, "active");
  assert.ok(domain[0].activated_at);
});

test("ensureInbox activates a pending domain and rejects a malformed address", async () => {
  const fresh = migratedDatabase();
  fresh.exec("INSERT INTO domains (name, status) VALUES ('example.com', 'pending')");
  const db = new SqliteD1(fresh);

  const result = await ensureInbox(db, MAILBOX);

  assert.deepEqual(result.created, { domain: false, activated: true, mailbox: true });
  assert.equal(fresh.prepare("SELECT status FROM domains").get().status, "active");
  await assert.rejects(() => ensureInbox(db, "not-an-address"), /valid inbox address/);
});
