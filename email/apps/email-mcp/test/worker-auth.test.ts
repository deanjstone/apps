import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import app from "../src/worker.js";

const MCP_URL = "https://mcp.example.com/email/mcp";
const MCP_REQUEST_INIT = {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
};

const withToken = (token: string | undefined): Env => ({ ...env, MCP_AUTH_TOKEN: token }) as Env;

describe("/email/mcp token gate", () => {
  it("refuses every request with 503 when MCP_AUTH_TOKEN is unset", async () => {
    const response = await app.request(MCP_URL, MCP_REQUEST_INIT, withToken(undefined));
    expect(response.status).toBe(503);
  });

  it("refuses a request with 503 even when it carries a bearer token and the secret is unset", async () => {
    const response = await app.request(
      MCP_URL,
      { ...MCP_REQUEST_INIT, headers: { ...MCP_REQUEST_INIT.headers, authorization: "Bearer anything" } },
      withToken(undefined),
    );
    expect(response.status).toBe(503);
  });

  it("rejects a wrong bearer token with 401 when the secret is set", async () => {
    const response = await app.request(
      MCP_URL,
      { ...MCP_REQUEST_INIT, headers: { ...MCP_REQUEST_INIT.headers, authorization: "Bearer wrong" } },
      withToken("right-token"),
    );
    expect(response.status).toBe(401);
  });

  it("lets a request with the right bearer token through when the secret is set", async () => {
    const response = await app.request(
      MCP_URL,
      { ...MCP_REQUEST_INIT, headers: { ...MCP_REQUEST_INIT.headers, authorization: "Bearer right-token" } },
      withToken("right-token"),
    );
    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(503);
  });
});
