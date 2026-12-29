import { createMcpHandler } from "agents/mcp/server";
import { MCP_READ_SCOPE, MCP_SCOPES, MCP_SEND_SCOPE, type McpIdentity } from "./auth-types.ts";
import { oauthError } from "./oauth-error.ts";
import { MCP_ROUTE } from "./route.ts";
import { createEmailServer, type McpEnv } from "./server.ts";

/**
 * Headless agents (homelab timers, agent-engine) cannot complete the OAuth
 * consent flow, so `/mcp` also accepts long-lived service tokens. A token is
 * `aest_` plus random bytes; the Worker only stores its SHA-256, in the
 * `MCP_SERVICE_TOKENS` secret, and the token itself lives in Bitwarden.
 */
export const SERVICE_TOKEN_PREFIX = "aest_";

export interface ServiceTokenEnv extends McpEnv {
  MCP_SERVICE_TOKENS?: string;
  MCP_SEND_ENABLED?: string;
}

export interface ServiceTokenEntry {
  name: string;
  sha256: string;
  scopes: string[];
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function isServiceToken(token: string): boolean {
  return token.startsWith(SERVICE_TOKEN_PREFIX);
}

/**
 * Parse `MCP_SERVICE_TOKENS`: a JSON array of `{ name, sha256, scopes }`.
 * Malformed entries and unknown scopes are dropped, so a bad secret fails closed.
 */
export function parseServiceTokens(config: string | undefined): ServiceTokenEntry[] {
  if (!config) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(config);
  } catch {
    console.error("MCP_SERVICE_TOKENS is not valid JSON; service tokens are disabled");
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry): ServiceTokenEntry[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { name, sha256, scopes } = entry as Record<string, unknown>;
    if (typeof name !== "string" || !NAME_PATTERN.test(name)) return [];
    if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) return [];
    if (!Array.isArray(scopes)) return [];
    const known = scopes.filter((scope): scope is string =>
      (MCP_SCOPES as readonly string[]).includes(scope as string)
    );
    return [{ name, sha256, scopes: known }];
  });
}

async function findServiceToken(
  token: string,
  entries: ServiceTokenEntry[],
): Promise<ServiceTokenEntry | null> {
  const digest = await sha256Hex(token);
  let match: ServiceTokenEntry | null = null;
  for (const entry of entries) {
    if (constantTimeEqual(digest, entry.sha256)) match = entry;
  }
  return match;
}

/** Serve `/mcp` for a request carrying an `aest_` bearer token. */
export async function serviceTokenFetch(request: Request, env: ServiceTokenEnv): Promise<Response> {
  const origin = new URL(request.url).origin;
  const authorization = request.headers.get("Authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  const entry = isServiceToken(token)
    ? await findServiceToken(token, parseServiceTokens(env.MCP_SERVICE_TOKENS))
    : null;
  if (!entry) {
    return oauthError(origin, 401, "invalid_token", "Invalid access token");
  }
  if (!entry.scopes.includes(MCP_READ_SCOPE)) {
    return oauthError(
      origin,
      403,
      "insufficient_scope",
      `The ${MCP_READ_SCOPE} scope is required`,
      MCP_READ_SCOPE,
    );
  }

  // The service identity is the actor for Send Attempts, idempotency keys and
  // the daily cap, so each token gets its own budget and audit trail.
  const subject = `service:${entry.name}`;
  const identity: McpIdentity = {
    email: subject,
    sub: subject,
    clientId: subject,
    canSend: entry.scopes.includes(MCP_SEND_SCOPE) && env.MCP_SEND_ENABLED !== "false",
  };
  const hostname = new URL(origin).hostname;
  const handler = createMcpHandler(
    () => createEmailServer({ ...env, WEB_APP_URL: origin }, identity),
    {
      route: MCP_ROUTE,
      allowedHostnames: [hostname],
      allowedOriginHostnames: [hostname],
      legacy: "stateless",
      responseMode: "auto",
    },
  );
  return handler.fetch(request, {
    authInfo: {
      token,
      clientId: subject,
      scopes: entry.scopes,
      extra: { service: entry.name },
    },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}
