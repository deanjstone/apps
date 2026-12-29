import assert from "node:assert/strict";
import { afterAll, test, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

// The provider imports `cloudflare:workers` and the MCP handler imports the
// agents SDK, neither of which Node can load. These tests drive the real OAuth
// provider through withMcp, so only those two runtime edges are stubbed.
vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class WorkerEntrypoint {} }));
vi.mock("agents/mcp/server", () => ({ createMcpHandler: () => () => new Response("mcp") }));

// Production sets global_fetch_strictly_public, which the provider requires
// before it will fetch a CIMD document at all. It reads the flag on import.
globalThis.Cloudflare = { compatibilityFlags: { global_fetch_strictly_public: true } };
const { withMcp } = await import("../src/mcp/index.ts");

// CIMD (client ID metadata documents) makes the provider fetch a client_id
// that is an https URL. /authorize parses the request before the in-Worker
// Access check, so with CIMD on an unauthenticated caller could make
// the Worker fetch any URL. claude.ai registers through DCR instead.

const ORIGIN = "https://mail.example.com";
const REDIRECT_URI = "https://client.example.com/callback";
const CIMD_CLIENT_ID = "https://attacker.example.com/oauth/client.json";
const ISSUER = "https://team.cloudflareaccess.com";
const AUDIENCE = "web-application-aud";
const key = await generateKeyPair("RS256");
const publicJwk = { ...await exportJWK(key.publicKey), kid: "test-key", alg: "RS256", use: "sig" };

afterAll(() => {
  delete globalThis.Cloudflare;
});

class MemoryKv {
  values = new Map();

  async get(key, options) {
    const value = this.values.get(key) ?? null;
    const type = typeof options === "string" ? options : options?.type;
    return value !== null && type === "json" ? JSON.parse(value) : value;
  }

  async put(key, value) {
    this.values.set(key, value);
  }

  async delete(key) {
    this.values.delete(key);
  }

  async list({ prefix = "" } = {}) {
    const keys = [...this.values.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name }));
    return { keys, list_complete: true, cursor: "" };
  }
}

class MemoryTransactionDatabase {
  rows = new Map();

  prepare(sql) {
    const statement = sql.replace(/\s+/g, " ").trim();
    return { bind: (...values) => ({ run: async () => this.#run(statement, values) }) };
  }

  #run(statement, values) {
    if (statement.startsWith("DELETE FROM oauth_authorization_transactions")) return { meta: { changes: 0 } };
    if (statement.startsWith("INSERT INTO oauth_authorization_transactions")) {
      const [tokenHash, ownerSub, requestJson] = values;
      this.rows.set(tokenHash, { ownerSub, requestJson });
      return { meta: { changes: 1 } };
    }
    throw new Error(`Unexpected SQL in test: ${statement}`);
  }
}

function fixture() {
  const outbound = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url) === `${ISSUER}/cdn-cgi/access/certs`) return Response.json({ keys: [publicJwk] });
    return Response.json({ client_id: CIMD_CLIENT_ID, client_name: "Attacker", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" });
  });
  const env = { OAUTH_KV: new MemoryKv(), DB: new MemoryTransactionDatabase(), WEB_ACCESS_TEAM_DOMAIN: ISSUER, WEB_ACCESS_AUD: AUDIENCE };
  const web = { fetch: () => new Response("web") };
  const handler = withMcp(web);
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  return { env, outbound, fetch: (request) => handler(request, env, ctx) };
}

async function accessAssertion() {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: ISSUER, aud: [AUDIENCE], sub: "owner-id", email: "owner@example.com", type: "app", iat: now, exp: now + 600 })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .sign(key.privateKey);
}

function authorizeUrl(clientId) {
  const url = new URL(`${ORIGIN}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("scope", "inbox.read");
  url.searchParams.set("state", "client-state");
  url.searchParams.set("code_challenge", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

test("an https URL client_id is refused as an unknown client without fetching it", async () => {
  const { outbound, fetch } = fixture();
  const response = await fetch(new Request(authorizeUrl(CIMD_CLIENT_ID)));
  assert.equal(response.status, 400);
  assert.match(await response.text(), /Invalid client_id/);
  assert.equal(outbound.mock.calls.length, 0);
});

test("authorization server metadata does not advertise CIMD support", async () => {
  const { fetch } = fixture();
  const response = await fetch(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`));
  assert.equal(response.status, 200);
  const metadata = await response.json();
  assert.equal(metadata.client_id_metadata_document_supported, false);
  assert.equal(metadata.registration_endpoint, `${ORIGIN}/mcp/oauth/register`);
});

test("a dynamically registered client still reaches consent", async () => {
  const { env, outbound, fetch } = fixture();
  const registered = await fetch(new Request(`${ORIGIN}/mcp/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "claude.ai", redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: "none" }),
  }));
  assert.equal(registered.status, 201);
  const { client_id: clientId } = await registered.json();

  const consent = await fetch(new Request(authorizeUrl(clientId), {
    headers: { "Cf-Access-Jwt-Assertion": await accessAssertion() },
  }));
  assert.equal(consent.status, 200);
  assert.match(await consent.text(), /Authorize /);
  assert.equal(env.DB.rows.size, 1);
  assert.deepEqual(outbound.mock.calls.map(([url]) => String(url)), [`${ISSUER}/cdn-cgi/access/certs`]);
});
