// Records the forward() calls a test's worker run makes, so the forwarding
// behaviour can be asserted without a real Email Routing destination. Set
// `fail` to make forward() reject, standing in for an unverified destination.
export interface ForwardRecorder {
  calls: string[];
  fail?: boolean;
}

export function fakeEmailMessage(
  raw: string,
  recorder: ForwardRecorder = { calls: [] },
): ForwardableEmailMessage {
  const bytes = new TextEncoder().encode(raw);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

  return {
    from: "unused@example.com",
    to: "agents@example.com",
    headers: new Headers(),
    raw: stream,
    rawSize: bytes.byteLength,
    canBeForwarded: true,
    setReject: () => {},
    forward: async (rcptTo: string): Promise<EmailSendResult> => {
      if (recorder.fail) throw new Error("destination address not verified");
      recorder.calls.push(rcptTo);
      return { messageId: `forwarded-${recorder.calls.length}` };
    },
    reply: async () => {
      throw new Error("reply() not implemented in test fixture");
    },
  };
}

export const SIMPLE_MESSAGE = [
  'From: "Alice" <alice@example.com>',
  "To: agents@example.com",
  "Subject: Hello there",
  "Message-ID: <msg1@example.com>",
  "Date: Mon, 10 Aug 2026 00:00:00 +0000",
  'Content-Type: text/plain; charset="utf-8"',
  "",
  "Hello, this is a test message.",
  "",
].join("\r\n");

export const REPLY_MESSAGE = [
  'From: "Bob" <bob@example.com>',
  "To: agents@example.com",
  "Subject: Re: Hello there",
  "Message-ID: <msg2@example.com>",
  "In-Reply-To: <msg1@example.com>",
  "References: <msg1@example.com>",
  "Date: Mon, 10 Aug 2026 00:05:00 +0000",
  'Content-Type: text/plain; charset="utf-8"',
  "",
  "This is a reply.",
  "",
].join("\r\n");

export const ATTACHMENT_MESSAGE = [
  'From: "Carol" <carol@example.com>',
  "To: agents@example.com",
  "Subject: With attachment",
  "Message-ID: <msg3@example.com>",
  "Date: Mon, 10 Aug 2026 00:10:00 +0000",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="BOUNDARY123"',
  "",
  "--BOUNDARY123",
  'Content-Type: text/plain; charset="utf-8"',
  "",
  "See attached file.",
  "",
  "--BOUNDARY123",
  'Content-Type: text/plain; name="note.txt"',
  'Content-Disposition: attachment; filename="note.txt"',
  "Content-Transfer-Encoding: base64",
  "",
  "aGVsbG8gd29ybGQ=",
  "",
  "--BOUNDARY123--",
  "",
].join("\r\n");
