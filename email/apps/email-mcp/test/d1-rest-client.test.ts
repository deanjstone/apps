import { afterEach, describe, expect, it, vi } from "vitest";
import { d1Query } from "../src/d1-rest-client.js";

function mockResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("d1Query", () => {
  it("sends the correct request shape and unwraps result[0]", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockResponse({
        success: true,
        errors: [],
        result: [{ success: true, meta: { changes: 1, last_row_id: 42 }, results: [{ id: 1 }] }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await d1Query(
      { apiToken: "tok", accountId: "acct", databaseId: "db" },
      "SELECT * FROM messages WHERE id = ?1",
      [1],
    );

    expect(result).toEqual({ results: [{ id: 1 }], changes: 1, lastRowId: 42 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acct/d1/database/db/query");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body as string)).toEqual({ sql: "SELECT * FROM messages WHERE id = ?1", params: [1] });
  });

  it("throws with the Cloudflare error detail on failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(mockResponse({ success: false, errors: [{ code: 7003, message: "Not found" }], result: [] }, 404));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      d1Query({ apiToken: "tok", accountId: "acct", databaseId: "db" }, "SELECT 1", []),
    ).rejects.toThrow("Not found");
  });
});
