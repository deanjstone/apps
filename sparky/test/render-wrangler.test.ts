import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderTemplate, resolveValues, templateKeys, type Exec } from "../scripts/render-wrangler.ts";

const template = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const noBws: Exec = async () => Promise.reject(new Error("no bws"));

describe("render-wrangler", () => {
  it("finds exactly the two Access placeholders in wrangler.jsonc", () => {
    expect(templateKeys(template)).toEqual(["SPARKY_ACCESS_TEAM_DOMAIN", "SPARKY_ACCESS_AUD"]);
  });

  it("fills them from the environment", async () => {
    const values = await resolveValues(templateKeys(template), { SPARKY_ACCESS_TEAM_DOMAIN: "a", SPARKY_ACCESS_AUD: "b" }, noBws);
    const rendered = renderTemplate(template, values);
    expect(rendered).toContain('"ACCESS_AUD": "b"');
    expect(templateKeys(rendered)).toEqual([]);
  });

  it("reads a missing value from Secrets Manager", async () => {
    const exec: Exec = async () => JSON.stringify([{ key: "SPARKY_ONE", value: "v" }]);
    await expect(resolveValues(["SPARKY_ONE"], {}, exec)).resolves.toEqual({ SPARKY_ONE: "v" });
  });

  it("names a missing key and never a value", async () => {
    await expect(resolveValues(["SPARKY_ONE"], {}, async () => "[]")).rejects.toThrow("SPARKY_ONE");
    await expect(resolveValues(["SPARKY_ONE"], {}, async () => "secret-output")).rejects.toThrow("did not print JSON");
  });
});
