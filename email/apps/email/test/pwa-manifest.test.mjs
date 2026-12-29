// iOS Safari exposes Web Push only to a Home Screen web app whose manifest has a
// standalone (or fullscreen) display. The whole host sits behind Cloudflare
// Access, so the manifest must be fetched with the Access cookie.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const html = readFileSync(`${ROOT}index.html`, "utf8");
const manifestLink = html.match(/<link[^>]*rel="manifest"[^>]*>/)?.[0];

describe("web app manifest", () => {
  it("is linked from index.html with credentials, so Access lets it through", () => {
    expect(manifestLink).toBeDefined();
    expect(manifestLink).toContain('href="/manifest.webmanifest"');
    expect(manifestLink).toContain('crossorigin="use-credentials"');
  });

  it("declares a standalone app at the root scope with existing icons", () => {
    const manifest = JSON.parse(readFileSync(`${ROOT}public/manifest.webmanifest`, "utf8"));
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.name).toBeTruthy();
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      expect(existsSync(`${ROOT}public${icon.src}`)).toBe(true);
    }
  });

  // iOS fills a transparent icon with black, which buries the near-black glyph.
  it("gives the Home Screen opaque icons with a light glyph", () => {
    const manifest = JSON.parse(readFileSync(`${ROOT}public/manifest.webmanifest`, "utf8"));
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
      expect.arrayContaining(["192x192", "512x512"]),
    );
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    expect(manifest.icons.every((icon) => icon.src.startsWith("/icons/"))).toBe(true);
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />');
    for (const file of ["apple-touch-icon.png", "icon-maskable-512.png"]) {
      const png = readFileSync(`${ROOT}public/icons/${file}`);
      // IHDR colour type 2 is RGB: no alpha channel, so nothing for iOS to fill.
      expect(png[25]).toBe(2);
    }
  });
});
