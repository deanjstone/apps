import type { ParsedEmail } from "./mime.js";

// Threading, per the spec: match In-Reply-To/References against existing
// threads. Exact matching against a prior message's Message-ID header is
// good enough for v1 (spec explicitly leaves the algorithm as an
// implementation detail) — check In-Reply-To first (the direct parent),
// then walk References oldest-to-newest looking for any known ancestor.
export async function resolveThreadId(db: D1Database, parsed: ParsedEmail): Promise<string> {
  const candidates = [parsed.inReplyTo, ...parsed.references].filter(
    (id): id is string => Boolean(id),
  );

  for (const candidate of candidates) {
    const row = await db
      .prepare("SELECT thread_id FROM messages WHERE message_id = ? LIMIT 1")
      .bind(candidate)
      .first<{ thread_id: string }>();
    if (row) {
      return row.thread_id;
    }
  }

  // No known ancestor — this message starts a new thread. Anchor the
  // thread_id on its own Message-ID when present (stable, human-inspectable);
  // fall back to a random id for the rare message with no Message-ID header.
  return parsed.messageId ?? crypto.randomUUID();
}
