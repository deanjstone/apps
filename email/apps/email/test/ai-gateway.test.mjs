import { test } from "vitest";
import assert from "node:assert/strict";
import { aiGatewayOptions } from "../src/worker/ai-gateway.ts";
import { labelNewThread } from "../src/worker/email/label.ts";

// AI calls optionally route through AI Gateway. The id is a config
// value; unset or blank must leave every call exactly as it was.

test("no gateway options when AI_GATEWAY_ID is unset or blank", () => {
  assert.equal(aiGatewayOptions({}), undefined);
  assert.equal(aiGatewayOptions({ AI_GATEWAY_ID: "" }), undefined);
  assert.equal(aiGatewayOptions({ AI_GATEWAY_ID: "   " }), undefined);
});

test("gateway options carry the id and app metadata, and never cache", () => {
  assert.deepEqual(aiGatewayOptions({ AI_GATEWAY_ID: " argus-ai " }), {
    id: "argus-ai",
    skipCache: true,
    metadata: { app: "email" },
  });
});

function labelEnv(gatewayId, calls) {
  const labels = [{ id: 1, name: "sponsor", condition: "A sponsorship offer" }];
  return {
    AI_GATEWAY_ID: gatewayId,
    DB: {
      prepare(sql) {
        return {
          bind() {
            return {
              async first() {
                return { subject: "Hi", from_address: "a@b.c", from_name: null, text_body: "x", mailbox_id: 1 };
              },
              async all() {
                return { results: labels };
              },
              async run() {},
            };
          },
        };
      },
    },
    AI: {
      async run(model, input, options) {
        calls.push(options);
        return { state: "Completed", result: { answers: { label_1: { noul: 0.1 } } } };
      },
    },
  };
}

test("label calls pass the gateway option when configured", async () => {
  const calls = [];
  await labelNewThread(labelEnv("argus-ai", calls), 7, 42);
  assert.deepEqual(calls, [{ gateway: { id: "argus-ai", skipCache: true, metadata: { app: "email" } } }]);
});

test("label calls pass no third argument when no gateway is configured", async () => {
  const calls = [];
  await labelNewThread(labelEnv(undefined, calls), 7, 42);
  assert.deepEqual(calls, [undefined]);
});
