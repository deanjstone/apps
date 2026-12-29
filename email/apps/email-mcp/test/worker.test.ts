import { describe, expect, it } from "vitest";
import app from "../src/worker.js";

const call = (token: string | undefined, authorization?: string) =>
  app.request(
    "/email/mcp",
    { method: "POST", headers: authorization ? { authorization } : {} },
    { MCP_AUTH_TOKEN: token },
  );

describe("the /mcp endpoint", () => {
  it("is closed while no token is configured", async () => {
    expect((await call(undefined)).status).toBe(503);
    expect((await call("", "Bearer ")).status).toBe(503);
  });

  it("rejects a wrong token", async () => {
    expect((await call("expected", "Bearer other")).status).toBe(401);
  });
});
