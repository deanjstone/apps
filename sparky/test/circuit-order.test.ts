import { describe, expect, it } from "vitest";
import { sortCircuitsByLabel } from "../src/app/circuit-order.ts";

describe("circuits sort A to Z by the name shown", () => {
  it("follows the owner's renamed labels, not the circuit ids", () => {
    const labels = { c1: "Kitchen", c2: "Aircon", c3: "Hot water" } as const;
    expect(sortCircuitsByLabel(["c1", "c2", "c3"], labels)).toEqual(["c2", "c3", "c1"]);
  });

  it("ignores case", () => {
    const labels = { c1: "bedroom", c2: "Aircon", c3: "Bathroom" } as const;
    expect(sortCircuitsByLabel(["c1", "c2", "c3"], labels)).toEqual(["c2", "c3", "c1"]);
  });

  it("sorts numbers naturally, so Circuit 2 comes before Circuit 10", () => {
    const labels = { c1: "Circuit 10", c2: "Circuit 2", c3: "Circuit 1" } as const;
    expect(sortCircuitsByLabel(["c1", "c2", "c3"], labels)).toEqual(["c3", "c2", "c1"]);
  });

  it("keeps the input unchanged", () => {
    const ids = ["c3", "c1", "c2"] as const;
    sortCircuitsByLabel(ids, { c1: "B", c2: "A", c3: "C" });
    expect(ids).toEqual(["c3", "c1", "c2"]);
  });
});
