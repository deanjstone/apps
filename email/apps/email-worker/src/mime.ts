import PostalMime, { type Address } from "postal-mime";

export interface ParsedEmail {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  sender: string;
  subject: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  bodyText: string;
}

export async function parseRawMime(raw: ArrayBuffer): Promise<ParsedEmail> {
  const email = await PostalMime.parse(raw);

  const references = (email.references ?? "")
    .split(/\s+/)
    .map((ref) => ref.trim())
    .filter(Boolean);

  return {
    messageId: email.messageId ?? null,
    inReplyTo: email.inReplyTo ?? null,
    references,
    sender: email.from?.address ?? "unknown",
    subject: email.subject ?? "",
    to: email.to ?? [],
    cc: email.cc ?? [],
    bcc: email.bcc ?? [],
    bodyText: email.text ?? stripHtml(email.html ?? ""),
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
