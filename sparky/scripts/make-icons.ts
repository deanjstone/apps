import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright-core";

/** Renders public/icon.svg to the PNG sizes the manifest and iOS home screen need. */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(resolve(root, "public/icon.svg"), "utf8");
const SIZES: Array<[string, number]> = [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
];

const browser = await webkit.launch();
try {
  for (const [name, size] of SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<body style="margin:0"><img src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}" width="${size}" height="${size}" style="display:block"></body>`,
    );
    await page.screenshot({ path: resolve(root, "public", name) });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`icons: wrote ${SIZES.length} PNGs to public/`);
