// the web UI is built only from deanjstone/frontend registry components.
// Every UI primitive must be a registry item installed by the shadcn CLI, and app
// code composes those primitives rather than hand-rolling its own.
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const REGISTRY_URL = "https://raw.githubusercontent.com/deanjstone/frontend/220c467305a5fdaf8368bc48e721148720cc231e/r/{name}.json";

// registry.json item names this app may vendor (all present at the pinned commit, components.json).
const REGISTRY_ITEMS = new Set([
  "theme", "utils", "button", "card", "label", "input", "dialog", "tabs", "badge", "alert-dialog", "avatar", "checkbox", "collapsible", "drawer", "dropdown-menu", "popover", "progress", "scroll-area", "select", "separator", "sheet", "skeleton", "slider", "sonner", "switch", "textarea", "message", "bubble", "marker", "attachment", "message-scroller", "tooltip", "use-mobile", "item", "empty", "sidebar", "spinner", "field", "input-group", "toggle", "toggle-group", "button-group", "app-shell", "app-switcher", "page-header", "empty-page", "settings-page", "login", "nav-link", "use-theme-preference",
]);

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

const itemName = (file) => basename(file, extname(file));
const appFiles = filesUnder(join(SRC, "web")).filter((file) => /\.tsx?$/.test(file));

describe("registry-only UI", () => {
  it("pins the frontend registry at one commit", () => {
    const config = JSON.parse(readFileSync(new URL("../components.json", import.meta.url), "utf8"));
    expect(config.registries).toEqual({ "@frontend": { url: REGISTRY_URL } });
  });

  it("every ui primitive is a frontend registry item", () => {
    const vendored = [...filesUnder(join(SRC, "components/ui")), join(SRC, "lib/utils.ts")];
    expect(vendored.length).toBeGreaterThan(10);
    expect(vendored.map(itemName).filter((name) => !REGISTRY_ITEMS.has(name))).toEqual([]);
  });

  it("ui primitives are built on Base UI, not upstream's Radix", () => {
    const radix = filesUnder(join(SRC, "components/ui")).filter((file) => /from ['"](radix-ui|@radix-ui\/)/.test(readFileSync(file, "utf8")));
    expect(radix).toEqual([]);
  });

  it("app code renders no hand-rolled form controls or dialogs", () => {
    const offenders = appFiles.filter((file) => /<(button|input|textarea|select|dialog)[\s>]/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("app code imports no component library except through the registry primitives", () => {
    const forbidden = /from ['"](@base-ui\/react|radix-ui|@radix-ui\/|@headlessui\/|@mui\/|antd|react-aria|@shadcn\/react)/;
    expect(appFiles.filter((file) => forbidden.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});
