import { MCP_ROUTE } from "./route.ts";

/** An RFC 6750 bearer error with a WWW-Authenticate challenge for `/mcp`. */
export function oauthError(
  origin: string,
  status: number,
  error: string,
  description: string,
  scope?: string,
): Response {
  const challenge = [
    'Bearer realm="Argus Email"',
    `error="${error}"`,
    `error_description="${description}"`,
    `resource_metadata="${origin}/.well-known/oauth-protected-resource${MCP_ROUTE}"`,
    ...(scope ? [`scope="${scope}"`] : []),
  ].join(", ");
  return Response.json(
    { error, error_description: description },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": challenge,
      },
    },
  );
}
