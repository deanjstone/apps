import type { Message } from "./types";

export const NO_INBOUND_REPLY_REASON =
  "Nothing to reply to: this conversation has only sent mail.";

const REPLY_FAILURE_FALLBACK = "The reply could not be sent.";
const REPLY_FAILURE_SUFFIX =
  "Your text is still here. Check Email Logs before creating a new send attempt.";

// The worker replies to the latest inbound Message (src/worker/email/reply.ts),
// so a Conversation with none has nothing to reply to.
export function canReplyToConversation(messages: ReadonlyArray<Pick<Message, "direction">>): boolean {
  return messages.some((message) => message.direction === "inbound");
}

export function replyFailureMessage(serverMessage: string | null | undefined): string {
  const lead = serverMessage?.trim() || REPLY_FAILURE_FALLBACK;
  const sentence = /[.!?]$/.test(lead) ? lead : `${lead}.`;
  return `${sentence} ${REPLY_FAILURE_SUFFIX}`;
}
