import { test } from "vitest";
import assert from "node:assert/strict";
import {
  canReplyToConversation,
  NO_INBOUND_REPLY_REASON,
  replyFailureMessage,
} from "../src/shared/reply-composer.ts";

test("a Conversation with only outbound Messages cannot be replied to", () => {
  assert.equal(canReplyToConversation([{ direction: "outbound" }]), false);
  assert.equal(canReplyToConversation([{ direction: "outbound" }, { direction: "outbound" }]), false);
  assert.equal(canReplyToConversation([]), false);
});

test("a Conversation with any inbound Message can be replied to", () => {
  assert.equal(canReplyToConversation([{ direction: "inbound" }]), true);
  assert.equal(canReplyToConversation([{ direction: "outbound" }, { direction: "inbound" }, { direction: "outbound" }]), true);
});

test("the no-inbound reason is one line explaining why there is no composer", () => {
  assert.equal(NO_INBOUND_REPLY_REASON, "Nothing to reply to: this conversation has only sent mail.");
  assert.ok(!NO_INBOUND_REPLY_REASON.includes("\n"));
});

test("reply failure copy ends the server sentence with a full stop before the suffix", () => {
  assert.equal(
    replyFailureMessage("No inbound message to reply to"),
    "No inbound message to reply to. Your text is still here. Check Email Logs before creating a new send attempt.",
  );
});

test("reply failure copy does not double existing terminal punctuation", () => {
  for (const message of ["Reply has too many recipients.", "Is the provider down?", "Rejected!"]) {
    const copy = replyFailureMessage(message);
    assert.ok(copy.startsWith(`${message} Your text is still here.`), copy);
  }
});

test("reply failure copy falls back when the server gave no message", () => {
  assert.equal(
    replyFailureMessage(null),
    "The reply could not be sent. Your text is still here. Check Email Logs before creating a new send attempt.",
  );
  assert.equal(replyFailureMessage("   "), replyFailureMessage(null));
});
