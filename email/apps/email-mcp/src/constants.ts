export const DEFAULT_LIST_LIMIT = 20;
export const MAX_LIST_LIMIT = 100;

// Matches apps/email-worker/wrangler.jsonc's r2_buckets[].bucket_name —
// both packages bind to the same bucket. Not sensitive, so it's a constant
// rather than an env var (one less thing to configure identically in two
// places).
export const R2_BUCKET_NAME = "argus-agent-email";
