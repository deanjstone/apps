import { describe, expect, it } from "vitest";
import { largestRemainder } from "../src/domain/round.ts";

describe("largestRemainder", () => {
  it("rounds thirds to whole percent that total 100", () => {
    const shown = largestRemainder([100 / 3, 100 / 3, 100 / 3], 100);
    expect(shown).toEqual([34, 33, 33]);
    expect(shown.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it("keeps an uneven split at 47.3 / 33.4 / 19.3 adding to 100", () => {
    const shown = largestRemainder([47.3, 33.4, 19.3], 100);
    expect(shown).toEqual([47, 34, 19]);
    expect(shown.reduce((sum, value) => sum + value, 0)).toBe(100);
  });

  it("gives the leftover cent to the largest remainder so the bill's cents add up", () => {
    const shownCents = largestRemainder([1000 / 3, 1000 / 3, 1000 / 3], 1000);
    expect(shownCents).toEqual([334, 333, 333]);
  });

  it("returns the values unchanged when they are already whole", () => {
    expect(largestRemainder([50, 30, 20], 100)).toEqual([50, 30, 20]);
  });
});
