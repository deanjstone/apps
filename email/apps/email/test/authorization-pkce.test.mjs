import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { authorizationHandler } from "../src/mcp/authorization.ts";

// The provider package imports `cloudflare:workers`, which Node cannot load.
// The handler only needs its AuthorizationError class at runtime.
vi.mock("@cloudflare/workers-oauth-provider", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
}));

// OAuth 2.1 and the MCP auth spec require PKCE with S256 for every client. The
// provider (0.10.3) refuses `plain` and requires PKCE of public clients, but a
// confidential client can omit it, so /authorize checks it itself.

const ORIGIN = "https://mail.example.com";
const REDIRECT_URI = "https://client.example.com/callback";
const ISSUER = "https://team.cloudflareaccess.com";
const AUDIENCE = "web-application-aud";
const ACCESS_ENV = { WEB_ACCESS_TEAM_DOMAIN: ISSUER, WEB_ACCESS_AUD: AUDIENCE };
const key = await generateKeyPair("RS256");
const publicJwk = { ...await exportJWK(key.publicKey), kid: "test-key", alg: "RS256", use: "sig" };

const CLIENTS = {
  confidential: { clientId: "confidential-client", clientName: "Confidential", redirectUris: [REDIRECT_URI], tokenEndpointAuthMethod: "client_secret_post" },
  public: { clientId: "public-client", clientName: "Public", redirectUris: [REDIRECT_URI], tokenEndpointAuthMethod: "none" },
};

async function accessAssertion() {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: ISSUER, aud: [AUDIENCE], sub: "owner-id", email: "owner@example.com", type: "app", iat: now, exp: now + 600 })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .sign(key.privateKey);
}

// Stands in for the provider's KV-backed helpers: parses the query the way
// parseAuthRequest does and records whether a grant was ever created.
function fakeProvider() {
  const grants = [];
  return {
    grants,
    async parseAuthRequest(request) {
      const url = new URL(request.url);
      return {
        responseType: url.searchParams.get("response_type") ?? "",
        clientId: url.searchParams.get("client_id") ?? "",
        redirectUri: url.searchParams.get("redirect_uri") ?? "",
        scope: (url.searchParams.get("scope") ?? "").split(" ").filter(Boolean),
        state: url.searchParams.get("state") ?? "",
        codeChallenge: url.searchParams.get("code_challenge") ?? undefined,
        codeChallengeMethod: url.searchParams.get("code_challenge_method") ?? undefined,
        resource: `${ORIGIN}/mcp`,
        issuer: ORIGIN,
      };
    },
    async lookupClient(clientId) {
      return Object.values(CLIENTS).find((client) => client.clientId === clientId) ?? null;
    },
    async completeAuthorization(options) {
      grants.push(options);
      return { redirectTo: `${REDIRECT_URI}?code=issued&state=${options.request.state}` };
    },
  };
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
      this.rows.set(tokenHash, { ownerSub, requestJson, consumed: false });
      return { meta: { changes: 1 } };
    }
    if (statement.startsWith("UPDATE oauth_authorization_transactions")) {
      const [, tokenHash, ownerSub, requestJson] = values;
      const row = this.rows.get(tokenHash);
      if (!row || row.consumed || row.ownerSub !== ownerSub || row.requestJson !== requestJson) return { meta: { changes: 0 } };
      row.consumed = true;
      return { meta: { changes: 1 } };
    }
    throw new Error(`Unexpected SQL in test: ${statement}`);
  }
}

function fixture(accessEnv = ACCESS_ENV) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    assert.equal(String(url), `${ISSUER}/cdn-cgi/access/certs`);
    return Response.json({ keys: [publicJwk] });
  });
  const provider = fakeProvider();
  const db = new MemoryTransactionDatabase();
  const env = { ...accessEnv, DB: db, OAUTH_PROVIDER: provider };
  return { provider, db, fetch: (request) => authorizationHandler.fetch(request, env, {}) };
}

function authorizeUrl(client, pkce) {
  const url = new URL(`${ORIGIN}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", client.clientId);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("scope", "inbox.read");
  url.searchParams.set("state", "client-state");
  for (const [name, value] of Object.entries(pkce)) url.searchParams.set(name, value);
  return url.toString();
}

function assertInvalidRequestRedirect(response) {
  assert.equal(response.status, 303);
  const location = new URL(response.headers.get("Location"));
  assert.equal(`${location.origin}${location.pathname}`, REDIRECT_URI);
  assert.equal(location.searchParams.get("error"), "invalid_request");
  assert.match(location.searchParams.get("error_description"), /S256/);
  assert.equal(location.searchParams.get("state"), "client-state");
}

const MISSING_OR_PLAIN = {
  "no code_challenge": {},
  "code_challenge_method=plain": { code_challenge: "plain-verifier-value", code_challenge_method: "plain" },
};

for (const [label, pkce] of Object.entries(MISSING_OR_PLAIN)) {
  for (const method of ["GET", "POST"]) {
    test(`a confidential client with ${label} is refused on ${method} before the Access check`, async () => {
      // No Access configuration and no assertion: reaching the Access check
      // would answer 503, so a redirect proves PKCE was checked first.
      const { provider, db, fetch } = fixture({});
      const response = await fetch(new Request(authorizeUrl(CLIENTS.confidential, pkce), {
        method,
        headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN } : {},
        body: method === "POST" ? new URLSearchParams({ decision: "approve", authorization_transaction: "x".repeat(64) }) : undefined,
      }));
      assertInvalidRequestRedirect(response);
      assert.equal(db.rows.size, 0);
      assert.equal(provider.grants.length, 0);
      assert.equal(globalThis.fetch.mock.calls.length, 0);
    });
  }

  test(`a confidential client with ${label} is refused even with a valid Access assertion`, async () => {
    const { provider, db, fetch } = fixture();
    const response = await fetch(new Request(authorizeUrl(CLIENTS.confidential, pkce), {
      headers: { "Cf-Access-Jwt-Assertion": await accessAssertion() },
    }));
    assertInvalidRequestRedirect(response);
    assert.equal(db.rows.size, 0);
    assert.equal(provider.grants.length, 0);
  });
}

for (const kind of ["confidential", "public"]) {
  test(`a ${kind} client using S256 reaches consent and can approve`, async () => {
    const { provider, db, fetch } = fixture();
    const url = authorizeUrl(CLIENTS[kind], {
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    });
    const assertionHeader = { "Cf-Access-Jwt-Assertion": await accessAssertion() };

    const consent = await fetch(new Request(url, { headers: assertionHeader }));
    assert.equal(consent.status, 200);
    const html = await consent.text();
    assert.match(html, /Authorize /);
    assert.equal(db.rows.size, 1);
    const transaction = html.match(/name="authorization_transaction" value="([^"]+)"/)[1];

    const approved = await fetch(new Request(url, {
      method: "POST",
      headers: { ...assertionHeader, "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN },
      body: new URLSearchParams({ authorization_transaction: transaction, decision: "approve" }),
    }));
    assert.equal(approved.status, 303);
    assert.equal(new URL(approved.headers.get("Location")).searchParams.get("code"), "issued");
    assert.equal(provider.grants.length, 1);
    assert.equal(provider.grants[0].request.codeChallengeMethod, "S256");
  });
}
