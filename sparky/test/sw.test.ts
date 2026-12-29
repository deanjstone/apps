import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://sparky.example";

type FetchEvent = {
  request: { method: string; url: string; mode: string };
  respondWith: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
};

const load = (network: Response) => {
  const stored: string[] = [];
  const deleted: string[] = [];
  const listeners = new Map<string, (event: never) => void>();
  const caches = {
    open: async () => ({ put: async (request: { url: string }) => void stored.push(request.url), match: async () => undefined }),
    keys: async () => ["sparky-v1"],
    delete: async (name: string) => void deleted.push(name),
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, listener: (event: never) => void) => void listeners.set(name, listener),
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  runInNewContext(source, { self, caches, URL, Response, fetch: async () => network });
  return { stored, deleted, listeners };
};

const basic = (headers: Record<string, string> = {}) => {
  const response = new Response("x", { headers });
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
};

const get = async (path: string, network: Response) => {
  const worker = load(network);
  const work: Promise<unknown>[] = [];
  let handled: Promise<Response> | undefined;
  const event: FetchEvent = {
    request: { method: "GET", url: `${ORIGIN}${path}`, mode: "cors" },
    respondWith: (response) => (handled = response),
    waitUntil: (promise) => void work.push(promise),
  };
  worker.listeners.get("fetch")!(event as never);
  await handled;
  await Promise.all(work);
  return { handled: handled !== undefined, stored: worker.stored };
};

describe("service worker", () => {
  it("never touches the dataset", async () => {
    expect(await get("/seed/dataset.json", basic())).toEqual({ handled: false, stored: [] });
  });

  it("does not keep a no-store response", async () => {
    expect((await get("/other", basic({ "cache-control": "private, no-store" }))).stored).toEqual([]);
  });

  it("keeps the app shell for offline use", async () => {
    expect((await get("/assets/app.js", basic())).stored).toEqual([`${ORIGIN}/assets/app.js`]);
  });

  it("drops the previous cache, which could hold a dataset", async () => {
    const worker = load(basic());
    let done: Promise<unknown> = Promise.resolve();
    worker.listeners.get("activate")!({ waitUntil: (promise: Promise<unknown>) => (done = promise) } as never);
    await done;
    expect(worker.deleted).toEqual(["sparky-v1"]);
  });
});
