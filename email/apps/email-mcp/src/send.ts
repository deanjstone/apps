// The only outbound-send path for the shared inbox: a small, self-contained
// fetch wrapper around the Cloudflare Email Sending API with no D1/R2
// dependency. (apps/email-worker once carried an unused copy; deleted in an earlier change.)

export interface SendEmailInput {
  to: string;
  from: string;
  subject: string;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
}

export interface SendEmailResult {
  delivered: string[];
  permanent_bounces: string[];
  queued: string[];
}

interface CloudflareEmailSendResponse {
  success: boolean;
  errors: { code: number; message: string }[];
  result: SendEmailResult | null;
}

export async function sendEmail(
  apiToken: string,
  accountId: string,
  input: SendEmailInput,
): Promise<SendEmailResult> {
  if (!input.html && !input.text) {
    throw new Error("agent-email-mcp: sendEmail requires at least one of html or text");
  }

  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: input.to,
        from: input.from,
        subject: input.subject,
        html: input.html,
        text: input.text,
        headers: input.headers,
      }),
    },
  );

  const body = (await response.json()) as CloudflareEmailSendResponse;

  if (!response.ok || !body.success || !body.result) {
    const detail = body.errors[0]?.message ?? `HTTP ${response.status}`;
    throw new Error(`agent-email-mcp: send failed — ${detail}`);
  }

  return body.result;
}
