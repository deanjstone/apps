import { beforeEach, describe, expect, it, vi } from "vitest";

const d1QueryMock = vi.fn();
const getR2ObjectTextMock = vi.fn();

vi.mock("../src/d1-rest-client.js", () => ({
  d1Query: (...args: unknown[]) => d1QueryMock(...args),
}));
vi.mock("../src/r2-rest-client.js", () => ({
  createR2Client: vi.fn(() => ({})),
  getR2ObjectText: (...args: unknown[]) => getR2ObjectTextMock(...args),
}));

const { RestEmailStore } = await import("../src/rest-store.js");

const CONFIG = {
  d1: { apiToken: "tok", accountId: "acct", databaseId: "db" },
  r2: { accountId: "acct", bucketName: "bucket", accessKeyId: "AKID", secretAccessKey: "SECRET" },
};

const RAW_MIME = [
  'From: "Alice" <alice@example.com>',
  "To: agents@example.com",
  "Subject: Hello there",
  "Message-ID: <msg1@example.com>",
  "Date: Mon, 10 Aug 2026 00:00:00 +0000",
  'Content-Type: text/plain; charset="utf-8"',
  "",
  "Hello, this is a test message.",
  "",
].join("\r\n");

beforeEach(() => {
  d1QueryMock.mockReset();
  getR2ObjectTextMock.mockReset();
});

describe("RestEmailStore.listEmails", () => {
  it("maps rows and applies keyset pagination the same way WorkerEmailStore does", async () => {
    d1QueryMock.mockResolvedValue({
      results: [
        { id: 3, message_id: "<c>", sender: "c@example.com", subject: "C", recipients_json: "{}", thread_id: "<c>", read_state: 0, trash_state: 0, received_at: 3 },
        { id: 2, message_id: "<b>", sender: "b@example.com", subject: "B", recipients_json: "{}", thread_id: "<b>", read_state: 0, trash_state: 0, received_at: 2 },
      ],
      changes: 0,
      lastRowId: 0,
    });

    const store = new RestEmailStore(CONFIG);
    const result = await store.listEmails({ limit: 1 });

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].id).toBe(3);
    expect(result.nextCursor).toBe("3");

    const [, , params] = d1QueryMock.mock.calls[0];
    expect(params).toEqual([null, null, 0, null, 2]); // limit+1 = 2, default trash_state excluded
  });
});

describe("RestEmailStore.getEmail", () => {
  it("fetches the R2 object and parses body/attachments via postal-mime", async () => {
    d1QueryMock.mockResolvedValue({
      results: [
        {
          id: 1,
          message_id: "<msg1@example.com>",
          sender: "alice@example.com",
          subject: "Hello there",
          recipients_json: "{}",
          thread_id: "<msg1@example.com>",
          read_state: 0,
          trash_state: 0,
          received_at: 1000,
          r2_key: "messages/x.eml",
        },
      ],
      changes: 0,
      lastRowId: 0,
    });
    getR2ObjectTextMock.mockResolvedValue(RAW_MIME);

    const store = new RestEmailStore(CONFIG);
    const detail = await store.getEmail(1);

    expect(detail?.sender).toBe("alice@example.com");
    expect(detail?.bodyText).toContain("test message");
    expect(getR2ObjectTextMock).toHaveBeenCalledWith(expect.anything(), "bucket", "messages/x.eml");
  });

  it("returns null when the D1 row doesn't exist", async () => {
    d1QueryMock.mockResolvedValue({ results: [], changes: 0, lastRowId: 0 });
    const store = new RestEmailStore(CONFIG);
    expect(await store.getEmail(999)).toBeNull();
  });
});

describe("RestEmailStore.markRead / setTrash", () => {
  it("markRead reports success based on D1's changes count", async () => {
    d1QueryMock.mockResolvedValue({ results: [], changes: 1, lastRowId: 0 });
    const store = new RestEmailStore(CONFIG);
    expect(await store.markRead(1)).toBe(true);

    d1QueryMock.mockResolvedValue({ results: [], changes: 0, lastRowId: 0 });
    expect(await store.markRead(999)).toBe(false);
  });

  it("setTrash binds the trashed flag as 0/1", async () => {
    d1QueryMock.mockResolvedValue({ results: [], changes: 1, lastRowId: 0 });
    const store = new RestEmailStore(CONFIG);
    await store.setTrash(1, true);
    expect(d1QueryMock).toHaveBeenCalledWith(CONFIG.d1, expect.stringContaining("trash_state = ?1"), [1, 1]);
  });
});
