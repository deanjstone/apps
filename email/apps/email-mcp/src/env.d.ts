// Secrets (wrangler secret put in Stage 4), not wrangler.jsonc bindings, so
// they aren't in the generated worker-configuration.d.ts. Augmenting both
// the bare global Env and the namespaced Cloudflare.Env — same pattern as
// apps/email-worker/src/env.d.ts.
interface EmailMcpSecrets {
  MCP_AUTH_TOKEN: string;
  CF_EMAIL_SEND_API_TOKEN: string;
  CF_EMAIL_ACCOUNT_ID: string;
  SHARED_INBOX_ADDRESS: string;
}

declare global {
  interface Env extends EmailMcpSecrets {}
  namespace Cloudflare {
    interface Env extends EmailMcpSecrets {}
  }
}

export {};
