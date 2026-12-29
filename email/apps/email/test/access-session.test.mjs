import { test } from "vitest";
import assert from "node:assert/strict";
import {
  createSessionExpiredStore,
  isAccessSessionExpired,
  SESSION_EXPIRED_MESSAGE,
} from "../src/shared/access-session.ts";

const ORIGIN = "https://mail.example.com";

test("an opaque redirect on a same-origin /api request is an expired Access session", () => {
  assert.equal(
    isAccessSessionExpired(undefined, { type: "opaqueredirect" }, "/api/mailboxes", ORIGIN),
    true,
  );
  assert.equal(
    isAccessSessionExpired(undefined, { type: "opaqueredirect" }, `${ORIGIN}/api/compose`, ORIGIN),
    true,
  );
});

test("a followed redirect that landed on cloudflareaccess.com is an expired Access session", () => {
  assert.equal(
    isAccessSessionExpired(
      undefined,
      { type: "basic", redirected: true, url: "https://team.cloudflareaccess.com/cdn-cgi/access/login/mail.example.com" },
      "/api/mailboxes",
      ORIGIN,
    ),
    true,
  );
});

test("a redirect to a non-Access host is not an expired session", () => {
  assert.equal(
    isAccessSessionExpired(
      undefined,
      { type: "basic", redirected: true, url: "https://evil.example/cloudflareaccess.com" },
      "/api/mailboxes",
      ORIGIN,
    ),
    false,
  );
  assert.equal(
    isAccessSessionExpired(
      undefined,
      { type: "basic", redirected: true, url: "https://notcloudflareaccess.com/login" },
      "/api/mailboxes",
      ORIGIN,
    ),
    false,
  );
});

test("a plain offline fetch TypeError does not read as an expired session", () => {
  assert.equal(
    isAccessSessionExpired(new TypeError("Failed to fetch"), undefined, "/api/mailboxes", ORIGIN),
    false,
  );
  assert.equal(
    isAccessSessionExpired(new TypeError("NetworkError when attempting to fetch resource."), undefined, `${ORIGIN}/api/threads`, ORIGIN),
    false,
  );
});

test("ordinary responses are not an expired session", () => {
  assert.equal(isAccessSessionExpired(undefined, { type: "basic", status: 200 }, "/api/mailboxes", ORIGIN), false);
  assert.equal(isAccessSessionExpired(undefined, { type: "basic", status: 500 }, "/api/mailboxes", ORIGIN), false);
  assert.equal(isAccessSessionExpired(undefined, undefined, "/api/mailboxes", ORIGIN), false);
});

test("an opaque redirect outside same-origin /api is ignored", () => {
  assert.equal(isAccessSessionExpired(undefined, { type: "opaqueredirect" }, "/assets/app.js", ORIGIN), false);
  assert.equal(isAccessSessionExpired(undefined, { type: "opaqueredirect" }, "https://other.example/api/mailboxes", ORIGIN), false);
  assert.equal(isAccessSessionExpired(undefined, { type: "opaqueredirect" }, "/apix/mailboxes", ORIGIN), false);
});

test("the banner copy tells the user to reload and sign in again", () => {
  assert.equal(SESSION_EXPIRED_MESSAGE, "Your session expired — reload to sign in again.");
});

test("the session-expired store notifies subscribers once and stays expired", () => {
  const store = createSessionExpiredStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => { calls += 1; });
  assert.equal(store.getSnapshot(), false);
  store.markExpired();
  store.markExpired();
  assert.equal(store.getSnapshot(), true);
  assert.equal(calls, 1);
  unsubscribe();
});
