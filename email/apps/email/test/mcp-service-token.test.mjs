import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  isServiceToken,
  parseServiceTokens,
  serviceTokenFetch,
  SERVICE_TOKEN_PREFIX,
} from "../src/mcp/service-token.ts";

const ORIGIN = "https://mail.example";
const READ_TOKEN = `${SERVICE_TOKEN_PREFIX}read0000000000000000000000000000000000000000`;
const SEND_TOKEN = `${SERVICE_TOKEN_PREFIX}send0000000000000000000000000000000000000000`;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function fixture(t, overrides = {}) {
  const db = new DatabaseSync(":memory:");
  t.onTestFinished(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync("migrations").filter((file) => file.endsWith(".sql")).sort()) {
    db.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  db.exec(`INSERT INTO domains (id, name, status) VALUES (1, 'example.com', 'active');
    INSERT INTO mailboxes (id, address, domain_id) VALUES (1, 'agents@example.com', 1);`);
  const sent = [];
  function statement(sql, args = []) {
    return {
      bind: (...values) => statement(sql, values),
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() {
        const result = db.prepare(sql).run(...args);
        return { meta: { changes: result.changes, last_row_id: result.lastInsertRowid } };
      },
    };
  }
  const env = {
    DB: {
      prepare: statement,
      async batch(statements) {
        db.exec("BEGIN IMMEDIATE");
        try {
          const results = [];
          for (const item of statements) results.push(await item.run());
          db.exec("COMMIT");
          return results;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    },
    RAW: { async put() {} },
    EMAIL: {
      async send(message) {
        sent.push(message);
        return { messageId: `message-${sent.length}@example.com` };
      },
    },
    MCP_SERVICE_TOKENS: JSON.stringify([
      { name: "reader", sha256: sha256(READ_TOKEN), scopes: ["inbox.read"] },
      { name: "homelab", sha256: sha256(SEND_TOKEN), scopes: ["inbox.read", "inbox.send"] },
    ]),
    ...overrides,
  };
  return { db, env, sent };
}

let nextId = 1;
async function rpc(env, token, method, params = {}) {
  const response = await serviceTokenFetch(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        Host: "mail.example",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
    env,
  );
  return { response, body: response.ok ? await readJsonRpc(response) : null };
}

async function readJsonRpc(response) {
  const text = await response.text();
  if ((response.headers.get("Content-Type") ?? "").includes("text/event-stream")) {
    const data = text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim());
    return JSON.parse(data.at(-1));
  }
  return JSON.parse(text);
}

function sendEmailCall(key) {
  return {
    name: "send_email",
    arguments: {
      inbox_id: "inbox_1",
      to: ["customer@example.com"],
      subject: "Status update",
      text: "All good.",
      idempotency_key: key,
    },
  };
}

test("service tokens are recognised by their prefix only", () => {
  assert.equal(isServiceToken(READ_TOKEN), true);
  assert.equal(isServiceToken("user:grant:secret"), false);
});

test("token config is parsed defensively and never keeps malformed entries", () => {
  assert.deepEqual(parseServiceTokens(undefined), []);
  assert.deepEqual(parseServiceTokens("not json"), []);
  assert.deepEqual(parseServiceTokens(JSON.stringify([
    { name: "ok", sha256: "a".repeat(64), scopes: ["inbox.read", "inbox.send", "admin"] },
    { name: "short-hash", sha256: "abc", scopes: ["inbox.read"] },
    { name: "", sha256: "b".repeat(64), scopes: ["inbox.read"] },
  ])), [{ name: "ok", sha256: "a".repeat(64), scopes: ["inbox.read", "inbox.send"] }]);
});

test("a valid read token lists inboxes but gets no send tools", async (t) => {
  const { env } = fixture(t);
  const tools = await rpc(env, READ_TOKEN, "tools/list");
  assert.equal(tools.response.status, 200);
  const names = tools.body.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ["get_conversation", "list_inboxes", "search_conversations"]);

  const inboxes = await rpc(env, READ_TOKEN, "tools/call", { name: "list_inboxes", arguments: {} });
  assert.equal(inboxes.body.result.isError, undefined);
  assert.equal(inboxes.body.result.structuredContent.inboxes[0].address, "agents@example.com");
});

test("an unknown or malformed token gets 401 with a bearer challenge", async (t) => {
  const { env } = fixture(t);
  for (const token of [`${SERVICE_TOKEN_PREFIX}wrong`, `${READ_TOKEN}x`]) {
    const { response } = await rpc(env, token, "tools/list");
    assert.equal(response.status, 401, token);
    assert.match(response.headers.get("WWW-Authenticate"), /error="invalid_token"/);
  }
});

test("no configured tokens means every service token is rejected", async (t) => {
  const { env } = fixture(t, { MCP_SERVICE_TOKENS: undefined });
  const { response } = await rpc(env, READ_TOKEN, "tools/list");
  assert.equal(response.status, 401);
});

test("a token without inbox.read gets 403 insufficient_scope", async (t) => {
  const token = `${SERVICE_TOKEN_PREFIX}sendonly00000000000000000000000000000000000`;
  const { env } = fixture(t, {
    MCP_SERVICE_TOKENS: JSON.stringify([{ name: "odd", sha256: sha256(token), scopes: ["inbox.send"] }]),
  });
  const { response } = await rpc(env, token, "tools/list");
  assert.equal(response.status, 403);
  assert.match(response.headers.get("WWW-Authenticate"), /error="insufficient_scope"/);
});

test("a send-scoped token sends once per idempotency key, attributed to the service", async (t) => {
  const { db, env, sent } = fixture(t);
  const first = await rpc(env, SEND_TOKEN, "tools/call", sendEmailCall("homelab-report-001"));
  assert.equal(first.body.result.structuredContent.status, "sent");
  const retry = await rpc(env, SEND_TOKEN, "tools/call", sendEmailCall("homelab-report-001"));
  assert.equal(retry.body.result.structuredContent.attempt_id, first.body.result.structuredContent.attempt_id);
  assert.equal(sent.length, 1);

  const attempt = db.prepare("SELECT actor_id FROM outbound_attempts").get();
  assert.equal(attempt.actor_id, "service:homelab");
  const budget = db.prepare("SELECT actor_id, send_count FROM mcp_send_budget").get();
  assert.deepEqual({ ...budget }, { actor_id: "service:homelab", send_count: 1 });
});

test("a send-scoped token respects the daily send cap", async (t) => {
  const { env, sent } = fixture(t, { MCP_DAILY_SEND_LIMIT: "1" });
  const first = await rpc(env, SEND_TOKEN, "tools/call", sendEmailCall("homelab-cap-0001"));
  assert.equal(first.body.result.structuredContent.status, "sent");
  const second = await rpc(env, SEND_TOKEN, "tools/call", sendEmailCall("homelab-cap-0002"));
  assert.equal(second.body.result.isError, true);
  assert.equal(JSON.parse(second.body.result.content[0].text).error.code, "daily_send_limit");
  assert.equal(sent.length, 1);
});

test("MCP_SEND_ENABLED=false hides send tools from service tokens too", async (t) => {
  const { env } = fixture(t, { MCP_SEND_ENABLED: "false" });
  const tools = await rpc(env, SEND_TOKEN, "tools/list");
  assert.equal(tools.body.result.tools.some((tool) => tool.name === "send_email"), false);
});

test("bearer tokens never reach the logs", async (t) => {
  const { env } = fixture(t);
  const calls = [];
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    vi.spyOn(console, level).mockImplementation((...args) => calls.push(args));
  }
  await rpc(env, `${SERVICE_TOKEN_PREFIX}wrong`, "tools/list");
  await rpc(env, SEND_TOKEN, "tools/call", sendEmailCall("homelab-log-0001"));
  const logged = JSON.stringify(calls);
  assert.equal(logged.includes(SEND_TOKEN), false);
  assert.equal(logged.includes(`${SERVICE_TOKEN_PREFIX}wrong`), false);
});

test("minted tokens carry the prefix and match their config entry", async () => {
  const { mintServiceToken } = await import("../scripts/service-token.mjs");
  const { token, entry } = mintServiceToken("homelab", ["inbox.read", "inbox.send"]);
  assert.equal(isServiceToken(token), true);
  assert.ok(token.length >= SERVICE_TOKEN_PREFIX.length + 43);
  assert.deepEqual(parseServiceTokens(JSON.stringify([entry])), [entry]);
  assert.equal(entry.sha256, sha256(token));
  assert.notEqual(mintServiceToken("homelab", ["inbox.read"]).token, token);
  assert.throws(() => mintServiceToken("Bad Name", ["inbox.read"]), /name/);
  assert.throws(() => mintServiceToken("homelab", ["admin"]), /scope/);
});
