// Cloudflare's native D1 REST Query API — used by the stdio transport to
// reach the same D1 database the Worker transport accesses via a native
// binding. Per the plan's design call one: mirrors mcp-server's "same
// backend, two transports both hit it directly" model, rather than proxying
// through the deployed Worker's /mcp HTTP route (which would need a Bearer
// token, contradicting the spec's explicit "stdio: no auth — OS-process
// trust boundary" decision).
//
// Endpoint/shape confirmed against Cloudflare's own API reference
// (developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/),
// not assumed — `result` is an array (one entry per query; a single {sql,
// params} request still returns `result: [{...}]`).

interface D1QueryResultEntry<T> {
  success?: boolean;
  meta?: {
    changes?: number;
    last_row_id?: number;
  };
  results?: T[];
}

interface D1QueryResponse<T> {
  success: boolean;
  errors: { code: number; message: string }[];
  result: D1QueryResultEntry<T>[];
}

export interface D1QueryResult<T> {
  results: T[];
  changes: number;
  lastRowId: number;
}

export interface D1RestConfig {
  apiToken: string;
  accountId: string;
  databaseId: string;
}

export async function d1Query<T>(
  config: D1RestConfig,
  sql: string,
  params: (string | number | boolean | null)[],
): Promise<D1QueryResult<T>> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/d1/database/${config.databaseId}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    },
  );

  const body = (await response.json()) as D1QueryResponse<T>;

  if (!response.ok || !body.success) {
    const detail = body.errors[0]?.message ?? `HTTP ${response.status}`;
    throw new Error(`agent-email-mcp: D1 REST query failed — ${detail}`);
  }

  const entry = body.result[0];
  return {
    results: entry?.results ?? [],
    changes: entry?.meta?.changes ?? 0,
    lastRowId: entry?.meta?.last_row_id ?? 0,
  };
}
