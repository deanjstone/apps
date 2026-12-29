import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit, type Page } from "playwright-core";

/**
 * Headless WebKit screenshots of every screen from the production build in dist/, at
 * 390×844 and 320 px wide, light and dark. One page at a time, closed at the end.
 * Usage: pnpm shots [outDir]   (default docs/screenshots)
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
// The build ships no dataset (scripts/strip-invented-seed.ts), so serve the invented one here.
const seed = resolve(root, "public/seed/dataset.json");
const outDir = resolve(process.argv[2] ?? join(root, "docs/screenshots"));
mkdirSync(outDir, { recursive: true });

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};

const server = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/api/ingested") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ readings: { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } } }));
    return;
  }
  if (path.startsWith("/api/")) {
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "not_found", detail: "Not found." }));
    return;
  }
  let file = join(dist, path === "/" ? "index.html" : path);
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) file = join(dist, "index.html");
  if (path === "/seed/dataset.json") file = seed;
  response.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
  createReadStream(file).pipe(response);
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;

// Pinned clocks: monitor data ends 14 Nov 2026 00:00 local time, so 14 Nov 09:00 is "fresh" and 17 Nov 09:00 is stale.
const FRESH = "2026-11-14T09:00:00+11:00";
const STALE = "2026-11-17T09:00:00+11:00";

const settle = (page: Page) => page.waitForTimeout(350);

const go = async (page: Page, hash: string, now = FRESH) => {
  await page.goto(`${base}/?now=${encodeURIComponent(now)}${hash}`, { waitUntil: "networkidle" });
  await page.waitForSelector("main");
  await settle(page);
};

const SCREENS: Array<{ name: string; run: (page: Page) => Promise<void> }> = [
  { name: "home", run: (page) => go(page, "#/home") },
  { name: "home-stale", run: (page) => go(page, "#/home", STALE) },
  { name: "history-bill-period", run: (page) => go(page, "#/history") },
  {
    name: "history-gap",
    run: async (page) => {
      await go(page, "#/history");
      for (let step = 0; step < 4; step += 1) await page.getByRole("button", { name: "Previous period" }).click();
      await settle(page);
    },
  },
  {
    name: "history-gap-dollars",
    run: async (page) => {
      await go(page, "#/history");
      for (let step = 0; step < 4; step += 1) await page.getByRole("button", { name: "Previous period" }).click();
      await page.getByRole("button", { name: "$", exact: true }).click();
      await settle(page);
    },
  },
  {
    name: "history-day",
    run: async (page) => {
      await go(page, "#/history");
      await page.getByRole("button", { name: "Day", exact: true }).click();
      await settle(page);
    },
  },
  {
    name: "history-year",
    run: async (page) => {
      await go(page, "#/history");
      await page.getByRole("button", { name: "Year", exact: true }).click();
      await settle(page);
    },
  },
  { name: "circuits", run: (page) => go(page, "#/circuits") },
  { name: "circuit-detail", run: (page) => go(page, "#/circuits/c1") },
  { name: "bills", run: (page) => go(page, "#/bills") },
  { name: "bill-detail", run: (page) => go(page, "#/bills/first-2025-12-27") },
  { name: "settings", run: (page) => go(page, "#/settings") },
  {
    name: "home-offline",
    run: async (page) => {
      await go(page, "#/home");
      await page.context().setOffline(true);
      await page.evaluate(() => dispatchEvent(new Event("offline")));
      await settle(page);
    },
  },
];

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

const browser = await webkit.launch();
let count = 0;
try {
  for (const viewport of VIEWPORTS) {
    for (const scheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      for (const screen of SCREENS) {
        await screen.run(page);
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (scrollWidth > viewport.width) errors.push(`${screen.name}: page scrolls sideways (${scrollWidth}px)`);
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height) });
        await settle(page);
        await page.screenshot({ path: join(outDir, `${viewport.width}-${scheme}-${screen.name}.png`) });
        await page.setViewportSize(viewport);
        count += 1;
        if (screen.name === "home-offline") await page.context().setOffline(false);
      }
      await context.close();
      if (errors.length > 0) {
        console.error(`${viewport.width} ${scheme}: ${errors.join("; ")}`);
        process.exitCode = 1;
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`shots: wrote ${count} screenshots to ${outDir}`);
