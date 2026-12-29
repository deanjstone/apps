// One R2 object per message: the complete raw MIME (headers + body +
// attachments together). get_email (Stage 3) extracts attachment content on
// demand from this single object — no separate per-attachment storage.
export async function writeRawMime(bucket: R2Bucket, raw: ArrayBuffer): Promise<string> {
  const key = `messages/${crypto.randomUUID()}.eml`;
  await bucket.put(key, raw, {
    httpMetadata: { contentType: "message/rfc822" },
  });
  return key;
}
