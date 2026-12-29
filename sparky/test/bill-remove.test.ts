import { describe, expect, it } from "vitest";
import { removeOutcome } from "../src/app/load-error.ts";

describe("what the screen does after asking to remove a bill", () => {
  it("reloads when the bill was removed, here or elsewhere", () => {
    expect(removeOutcome(200, { deleted: "upload-0" })).toEqual({ reload: true });
    expect(removeOutcome(404, { error: "not_found" })).toEqual({ reload: true });
  });

  it("shows the Worker's own sentence", () => {
    const detail = "The bill could not be removed, and its file could not be put back. Send the bill's file again to restore it.";
    expect(removeOutcome(500, { error: "bill_not_removed", detail })).toEqual({ reload: false, message: detail });
  });

  it("falls back to a plain sentence when there is none", () => {
    expect(removeOutcome(502, null)).toEqual({ reload: false, message: "The bill could not be removed. Try again." });
  });
});
