import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { R2_BUCKET_NAME } from "./constants.js";
import { RestEmailStore } from "./rest-store.js";
import { sendEmail } from "./send.js";
import { createServer } from "./tools.js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`agent-email-mcp: missing required env var ${name}`);
  return value;
}

// Local stdio: no MCP-level auth (OS-process trust boundary, same as every
// other local Argus MCP server) — but it still needs real Cloudflare
// credentials to reach D1/R2 directly, same as mcp-server's stdio transport
// needing SUPABASE_SERVICE_ROLE_KEY. "No auth" refers to this package's own
// transport-level gate, not to whether backend API calls carry credentials.
const accountId = requireEnv("CF_EMAIL_ACCOUNT_ID"); // shared across D1/R2/Email Sending
const store = new RestEmailStore({
  d1: {
    apiToken: requireEnv("CF_D1_API_TOKEN"),
    accountId,
    databaseId: requireEnv("CF_D1_DATABASE_ID"),
  },
  r2: {
    accountId,
    bucketName: R2_BUCKET_NAME,
    accessKeyId: requireEnv("CF_R2_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("CF_R2_SECRET_ACCESS_KEY"),
  },
});

const apiToken = requireEnv("CF_EMAIL_SEND_API_TOKEN");
const sendEmailFn = (input: Parameters<typeof sendEmail>[2]) => sendEmail(apiToken, accountId, input);

const server = createServer(store, sendEmailFn, requireEnv("SHARED_INBOX_ADDRESS"));
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("argus-agent-email-mcp running in stdio mode");
