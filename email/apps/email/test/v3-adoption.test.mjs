// Guards the move to frontend v3: the pin, the theme preference
// wiring, and the overrides v3's theme replaces.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { themeCookieDomain } from "../src/lib/theme-domain.ts";
import { themeInitScript } from "../src/lib/theme-preference.ts";
import { APPS } from "../src/web/apps.ts";
import { SECTIONS, isInternalHref } from "../src/web/shell-nav.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(join(ROOT, file), "utf8");

const filesUnder = (dir) =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
  );
const webSources = filesUnder("src/web").filter((file) => /\.tsx?$/.test(file));

describe("frontend v3 adoption", () => {
  it("pins the @frontend alias to one commit of the public registry", () => {
    const { registries } = JSON.parse(read("components.json"));
    expect(registries["@frontend"].url).toBe(
      "https://raw.githubusercontent.com/deanjstone/frontend/220c467305a5fdaf8368bc48e721148720cc231e/r/{name}.json",
    );
  });

  it("applies the stored theme before first paint with the registry script", () => {
    const html = read("index.html");
    expect(html).not.toMatch(/<html[^>]*class="dark"/);
    expect(html).toContain(`<script>${themeInitScript()}</script>`);
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("</head>"));
  });

  it("lets the page draw under the iPhone status bar and home indicator", () => {
    expect(read("index.html")).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover/);
  });

  it("ships the six registry themes, each light and dark", () => {
    const css = read("src/web/index.css");
    for (const theme of ["default", "t3-chat", "grove", "ocean", "ember", "iris"]) {
      expect(css).toContain(`[data-theme="${theme}"] {`);
      expect(css).toContain(`[data-theme="${theme}"].dark {`);
    }
  });

  it("is no longer light-only and keeps no local colour tokens", () => {
    const css = read("src/web/index.css");
    expect(css).not.toMatch(/html\s*\{[^}]*color-scheme:\s*light/);
    expect(css).not.toMatch(/--(?:canvas|selection|scrollbar)\s*:/);
    expect(css).not.toMatch(/--color-canvas/);
    expect(webSources.filter((file) => /\bbg-canvas\b/.test(read(file)))).toEqual([]);
  });

  it("keeps the email iframe's own light palette, since that is email content", () => {
    expect(read("src/web/email-html.ts")).toContain("color-scheme: only light");
  });

  it("shares the theme cookie across the shared domain and nowhere else", () => {
    expect(themeCookieDomain("mail.example.com")).toBe(".example.com");
    expect(themeCookieDomain("localhost")).toBeUndefined();
    expect(themeCookieDomain("evilexample.com")).toBeUndefined();
  });

  it("lists this app in the switcher", () => {
    expect(APPS.map((app) => app.id)).toContain("mail");
  });

  it("offers inbox, archive and settings as the three sections, all in-app paths", () => {
    expect(SECTIONS.map((section) => section.id)).toEqual(["inbox", "archive", "settings"]);
    expect(SECTIONS.every((section) => isInternalHref(section.href))).toBe(true);
  });

  it("routes only same-origin paths through the router", () => {
    expect(isInternalHref("/inbox")).toBe(true);
    expect(isInternalHref("/settings/inboxes/3")).toBe(true);
    expect(isInternalHref("https://ops.example.com")).toBe(false);
    expect(isInternalHref("//evil.example")).toBe(false);
    expect(isInternalHref("mailto:a@b.c")).toBe(false);
  });

  it("carries the iPhone head tags and no zoom lock (pinch zoom stays on, WCAG 1.4.4)", () => {
    const html = read("index.html");
    expect(html).not.toMatch(/maximum-scale|user-scalable/);
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="default" />');
    expect(html).toMatch(/<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#f5f7f8" \/>/);
    expect(html).toMatch(/<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#17212b" \/>/);
  });
});

describe("curve-safe mail shell", () => {
  const app = read("src/web/App.tsx");

  it("sizes the mail workspace from the shell's workspace variable, not a 100dvh magic number", () => {
    expect(app).toContain("--shell-workspace");
    expect(app).not.toMatch(/100dvh-(?:env|\d)|env\(safe-area/);
  });

  it("runs the mail panes full-bleed below lg and keeps the card from lg", () => {
    expect(app).toContain("max-lg:-ml-(--edge-x)");
    expect(app).toContain("max-lg:-mr-(--edge-x-end)");
    expect(app).toContain("lg:rounded-xl lg:border");
  });

  it("does not pull the pane over the landscape rail: no negative left margin there", () => {
    expect(app).toContain('const RAIL_QUERY = "(orientation: landscape) and (max-height: 500px)"');
    expect(app).toContain("MAIL_RAIL_HEIGHT");
    expect(app).not.toMatch(/MAIL_WORKSPACE =\s*"[^"]*max-lg:-ml-/);
  });

  it("goes to focus mode on a phone with a thread open, and only then", () => {
    expect(app).toContain('const PHONE_QUERY = "(max-width: 767px)"');
    expect(app).toMatch(/const focusThread = isMailView && isPhone && selectedThread !== null/);
    expect(app).toContain('chrome={focusThread ? "none" : "full"}');
  });

  it("offers Compose as a floating button at the corner on a phone, hidden from md (header Compose) and in focus mode", () => {
    expect(app).toMatch(/isMailView && !focusThread \?/);
    expect(app).toContain("right-[max(var(--corner-clear),var(--safe-r))]");
    expect(app).toContain("bottom-[calc(var(--edge-b)+4.5rem)]");
    expect(app).toContain("md:hidden");
    expect(app).toContain("max-md:hidden");
  });

  it("keeps the pane text clear of the display curve", () => {
    const view = read("src/web/components/ThreadView.tsx");
    expect(view).toContain("pr-[max(1rem,var(--safe-r))]");
    expect(view).not.toMatch(/\bpx-4\b/);
  });

  it("keeps form text at 16px so iOS does not zoom on focus", () => {
    expect(read("src/web/components/ThreadList.tsx")).not.toMatch(/placeholder="Search conversations"[\s\S]{0,400}text-\[13px\]/);
    expect(read("src/web/components/ThreadView.tsx")).not.toMatch(/aria-label="Reply"[\s\S]{0,400}text-sm leading-6/);
  });
});
