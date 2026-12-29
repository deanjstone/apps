import { describe, expect, it } from "vitest";
import { parseRoute } from "../src/app/router.ts";

describe("parseRoute", () => {
  it("opens the whole-house History chart for the old rest link", () => {
    expect(parseRoute("#/circuits/rest")).toEqual({ tab: "history", id: null });
  });

  it("still opens a circuit by id", () => {
    expect(parseRoute("#/circuits/c2")).toEqual({ tab: "circuits", id: "c2" });
  });
});
