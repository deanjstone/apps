import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FONT, FONT_LABELS, FONTS, applyFont, loadFont, parseFont, saveFont } from "../src/app/font.ts";

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

describe("font option", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("offers IBM Plex Sans as the default and Aspekta + Azeret Mono as the second option", () => {
    expect(FONTS).toEqual(["default", "aspekta"]);
    expect(DEFAULT_FONT).toBe("default");
    expect(FONT_LABELS.default).toBe("IBM Plex Sans");
    expect(FONT_LABELS.aspekta).toBe("Aspekta + Azeret Mono");
  });

  it("falls back to the default for a missing or unknown stored value", () => {
    expect(parseFont(null)).toBe("default");
    expect(parseFont("")).toBe("default");
    expect(parseFont("comic-sans")).toBe("default");
    expect(loadFont()).toBe("default");
  });

  it("keeps the saved choice across a reload", () => {
    saveFont("aspekta");
    expect(loadFont()).toBe("aspekta");
    saveFont("default");
    expect(loadFont()).toBe("default");
  });

  it("sets data-font for Aspekta and removes it for the default", () => {
    const attributes = new Map<string, string>();
    const root = {
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
    };

    applyFont("aspekta", root);
    expect(attributes.get("data-font")).toBe("aspekta");

    applyFont("default", root);
    expect(attributes.has("data-font")).toBe(false);
  });
});
