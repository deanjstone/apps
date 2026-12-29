import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT } from "./constants.js";
import type { SendEmailInput, SendEmailResult } from "./send.js";
import type { EmailStore, MessageSummary } from "./types.js";

type SC = Record<string, unknown>;

function parseDate(label: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`Invalid ${label}: "${value}" is not a parseable date`);
  return ms;
}

function formatSummary(m: MessageSummary): string {
  const flags = [m.readState ? "read" : "unread", m.trashState ? "trashed" : null].filter(Boolean);
  return `**#${m.id}** ${m.subject} — from ${m.sender} [${flags.join(", ")}] (thread ${m.threadId})`;
}

export type SendEmailFn = (input: SendEmailInput) => Promise<SendEmailResult>;

// The shared inbox address is private (the secrets standard), so the caller reads it from its
// environment (SHARED_INBOX_ADDRESS) and hands it in.
export function createServer(store: EmailStore, sendEmailFn: SendEmailFn, sharedInboxAddress: string): McpServer {
  const server = new McpServer({
    name: "argus-agent-email-mcp",
    version: "0.1.0",
  });
  registerEmailTools(server, store, sendEmailFn, sharedInboxAddress);
  return server;
}

function registerEmailTools(server: McpServer, store: EmailStore, sendEmailFn: SendEmailFn, sharedInboxAddress: string): void {
  // ── list_emails ── auto-approved ────────────────────────────────────────
  server.registerTool(
    "list_emails",
    {
      title: "List emails",
      description: `List recent messages in the shared inbox, newest first. Trash is excluded unless trash_state is explicitly set to true.

Args:
  - limit (number): Max results (default ${DEFAULT_LIST_LIMIT}, max ${MAX_LIST_LIMIT})
  - cursor (string?): Opaque pagination cursor from a previous call's nextCursor
  - thread_id (string?): Filter to one thread
  - read_state (boolean?): Filter by read/unread
  - trash_state (boolean?): Filter by trash state (omit to exclude trash)

Returns: Paginated metadata rows, each carrying a thread_id (no separate thread-grouping tool exists — group client-side if needed).`,
      inputSchema: z.object({
        limit: z.number().int().min(1).max(MAX_LIST_LIMIT).default(DEFAULT_LIST_LIMIT),
        cursor: z.string().optional(),
        thread_id: z.string().optional(),
        read_state: z.boolean().optional(),
        trash_state: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ limit, cursor, thread_id, read_state, trash_state }) => {
      const result = await store.listEmails({
        limit,
        cursor,
        threadId: thread_id,
        readState: read_state,
        trashState: trash_state,
      });
      if (!result.messages.length) {
        return { content: [{ type: "text", text: "No messages match." }] };
      }
      const text = result.messages.map(formatSummary).join("\n");
      return {
        content: [{ type: "text", text: `${result.messages.length} message(s):\n\n${text}` }],
        structuredContent: { ...result },
      };
    },
  );

  // ── get_email ── auto-approved ──────────────────────────────────────────
  server.registerTool(
    "get_email",
    {
      title: "Get email",
      description: `Fetch the full content of a specific message by id, including attachments extracted from the stored raw MIME.

Args:
  - id (number): Message id (from list_emails/search_emails)

Returns: Full metadata plus body text/html and any attachments (filename, MIME type, base64 content).`,
      inputSchema: z.object({ id: z.number().int() }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      const message = await store.getEmail(id);
      if (!message) {
        return { content: [{ type: "text", text: `No message found for id ${id}.` }] };
      }
      const attachmentNote = message.attachments.length
        ? `\n\nAttachments: ${message.attachments.map((a) => a.filename ?? "(unnamed)").join(", ")}`
        : "";
      return {
        content: [
          {
            type: "text",
            text: `${formatSummary(message)}\n\n${message.bodyText}${attachmentNote}`,
          },
        ],
        structuredContent: { ...message },
      };
    },
  );

  // ── search_emails ── auto-approved ──────────────────────────────────────
  server.registerTool(
    "search_emails",
    {
      title: "Search emails",
      description: `Full-text search over subject and body. Trash is excluded unless trash_state is explicitly set to true.

Args:
  - query (string): Search query (FTS5 MATCH syntax)
  - sender (string?): Filter by exact sender address
  - date_range ({from?, to?}?): ISO date strings, inclusive
  - read_state (boolean?): Filter by read/unread
  - trash_state (boolean?): Filter by trash state (omit to exclude trash)
  - limit (number): Max results (default ${DEFAULT_LIST_LIMIT}, max ${MAX_LIST_LIMIT})

Returns: Matching messages, each carrying a thread_id.`,
      inputSchema: z.object({
        query: z.string().min(1),
        sender: z.string().optional(),
        date_range: z.object({ from: z.string().optional(), to: z.string().optional() }).optional(),
        read_state: z.boolean().optional(),
        trash_state: z.boolean().optional(),
        limit: z.number().int().min(1).max(MAX_LIST_LIMIT).default(DEFAULT_LIST_LIMIT),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ query, sender, date_range, read_state, trash_state, limit }) => {
      const results = await store.searchEmails({
        query,
        sender,
        dateFrom: parseDate("date_range.from", date_range?.from),
        dateTo: parseDate("date_range.to", date_range?.to),
        readState: read_state,
        trashState: trash_state,
        limit,
      });
      if (!results.length) {
        return { content: [{ type: "text", text: `No messages matched: "${query}"` }] };
      }
      const text = results.map(formatSummary).join("\n");
      return {
        content: [{ type: "text", text: `${results.length} result(s):\n\n${text}` }],
        structuredContent: { results } as SC,
      };
    },
  );

  // ── mark_read ── auto-approved ──────────────────────────────────────────
  server.registerTool(
    "mark_read",
    {
      title: "Mark read",
      description: `Mark a message read. Low-risk, no confirmation required.

Args:
  - id (number): Message id

Returns: Confirmation or not-found message.`,
      inputSchema: z.object({ id: z.number().int() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      const ok = await store.markRead(id);
      return {
        content: [{ type: "text", text: ok ? `Marked #${id} read.` : `No message found for id ${id}.` }],
      };
    },
  );

  // ── trash_email ── prompt-required ──────────────────────────────────────
  server.registerTool(
    "trash_email",
    {
      title: "Trash email",
      description: `Soft-delete a message (sets a trash-state flag; the R2 object is untouched, always recoverable via untrash_email).

Args:
  - id (number): Message id

Returns: Confirmation or not-found message.`,
      inputSchema: z.object({ id: z.number().int() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      const ok = await store.setTrash(id, true);
      return {
        content: [{ type: "text", text: ok ? `Trashed #${id}.` : `No message found for id ${id}.` }],
      };
    },
  );

  // ── untrash_email ── prompt-required ────────────────────────────────────
  server.registerTool(
    "untrash_email",
    {
      title: "Untrash email",
      description: `Reverse a previous trash_email call.

Args:
  - id (number): Message id

Returns: Confirmation or not-found message.`,
      inputSchema: z.object({ id: z.number().int() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      const ok = await store.setTrash(id, false);
      return {
        content: [{ type: "text", text: ok ? `Untrashed #${id}.` : `No message found for id ${id}.` }],
      };
    },
  );

  // ── send_email ── always-manual, no auto-approve path ever ─────────────
  server.registerTool(
    "send_email",
    {
      title: "Send email",
      description: `Send a message from the shared inbox (${sharedInboxAddress}). Every send requires explicit human confirmation — this tool is never auto-approved, regardless of client configuration.

Args:
  - to (string): Recipient address
  - subject (string): Subject line
  - body (string): Plain-text body
  - thread_id (string?): Reply within an existing thread — sets In-Reply-To/References to that thread's most recent message. No cc/bcc in v1.

Returns: Delivery result, or throws if the send failed (no retry).`,
      inputSchema: z.object({
        to: z.string().min(1),
        subject: z.string().min(1),
        body: z.string().min(1),
        thread_id: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async ({ to, subject, body, thread_id }) => {
      const headers: Record<string, string> = {};
      if (thread_id) {
        const parent = await store.listEmails({ limit: 1, threadId: thread_id });
        const parentMessageId = parent.messages[0]?.messageId;
        if (parentMessageId) {
          headers["In-Reply-To"] = parentMessageId;
          headers.References = parentMessageId;
        }
      }

      const result = await sendEmailFn({
        to,
        from: sharedInboxAddress,
        subject,
        text: body,
        headers: Object.keys(headers).length ? headers : undefined,
      });

      return {
        content: [{ type: "text", text: `Sent to ${to}: ${result.delivered.join(", ") || "queued"}` }],
        structuredContent: { ...result },
      };
    },
  );
}
