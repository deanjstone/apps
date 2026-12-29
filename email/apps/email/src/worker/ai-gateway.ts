/**
 * Workers AI calls optionally route through Cloudflare AI Gateway,
 * for request logs, rate limits and per-app usage. The gateway id is the
 * AI_GATEWAY_ID var; unset or blank returns undefined, which leaves every call
 * exactly as it was, so a Worker keeps working before the gateway exists.
 *
 * Responses are never cached: the label and draft calls are non-repeating, and
 * `skipCache` keeps a gateway-level default TTL from caching them.
 */
export interface AiGatewayOptions {
  id: string;
  skipCache: true;
  metadata: { app: string };
}

export function aiGatewayOptions(env: { AI_GATEWAY_ID?: string }): AiGatewayOptions | undefined {
  const id = env.AI_GATEWAY_ID?.trim();
  if (!id) return undefined;
  return { id, skipCache: true, metadata: { app: "email" } };
}
