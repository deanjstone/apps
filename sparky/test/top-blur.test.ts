// (frontend#10, frontend#20): move sparky onto the shared AppShell from
// deanjstone/frontend v3.45.2 so iOS drops its top-of-page scroll-edge blur and the
// 12px status strip does not clip the top edge of the header card.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("top-of-page blur and shared app shell", () => {
  it("sets apple-mobile-web-app-status-bar-style to default and never black-translucent", () => {
    const html = read("index.html");
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="default" />');
    expect(html).not.toContain("black-translucent");
    expect(html).toContain("viewport-fit=cover");
  });

  it("pins @frontend in components.json to v3.45.2", () => {
    const configPath = join(root, "components.json");
    expect(existsSync(configPath)).toBe(true);
    const config = JSON.parse(readFileSync(configPath, "utf8")) as {
      registries?: Record<string, { url?: string }>;
    };
    expect(config.registries?.["@frontend"]?.url).toContain("/deanjstone/frontend/v3.45.2/r/{name}.json");
  });

  it("pulls the v3.45.2 AppShell with the 12px status fill and aligned header/rail offsets", () => {
    const shellPath = join(root, "src/components/app-shell.tsx");
    expect(existsSync(shellPath)).toBe(true);
    const shell = readFileSync(shellPath, "utf8");
    expect(shell).toContain("h-[calc(env(safe-area-inset-top)+max(0.75rem,12px))]");
    expect(shell).not.toContain("h-[calc(env(safe-area-inset-top)+0.5rem)] bg-background");
    expect(shell).toContain("pt-[calc(env(safe-area-inset-top)+max(0.75rem,12px))]");
    expect(shell).not.toContain("pt-[calc(env(safe-area-inset-top)+0.5rem)]");
    expect(shell).toContain("[--shell-top:calc(var(--safe-t)_+_min(4.25rem,102px))]");
    expect(shell).toContain(
      "max-md:after:bg-[linear-gradient(to_bottom,var(--background),transparent)] [@media(orientation:landscape)_and_(max-height:500px)]:static",
    );
    expect(shell).toContain("[@media(orientation:landscape)_and_(max-height:500px)]:top-[max(0.5rem,calc(var(--safe-t)+max(0.75rem,12px)))]");
    expect(read("src/components/focus-back.tsx")).toContain("top-[max(1rem,calc(var(--safe-t)+max(0.75rem,12px)))]");
  });

  it("ships StatusStrip for bare loading and error views outside AppShell", () => {
    const stripPath = join(root, "src/components/status-strip.tsx");
    expect(existsSync(stripPath)).toBe(true);
    expect(readFileSync(stripPath, "utf8")).toContain("max(0.75rem,12px)");
    expect(read("src/app/data.tsx")).toContain("StatusStrip");
  });

  it("renders every screen inside AppShell with no local copy of the old header or tab bar", () => {
    const app = read("src/app/App.tsx");
    expect(app).toContain("AppShell");
    expect(app).not.toContain("<header");
    expect(app).not.toContain("<nav");
    expect(app).not.toContain("backdrop-blur");
  });

  it("updates design-system tokens to v3.45.2 including toggle-group-item touch targets", () => {
    const tokens = read("src/design-system/tokens.css");
    expect(tokens).toContain('[data-slot="toggle-group-item"]');
  });
});
