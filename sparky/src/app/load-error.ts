export const REMOVE_FAILED = "The bill could not be removed. Try again.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const codeOf = (body: unknown): string | null => {
  if (!isRecord(body) || typeof body.error !== "string") return null;
  return body.error;
};

const detailOf = (body: unknown): string | null => {
  if (!isRecord(body) || typeof body.detail !== "string") return null;
  const detail = body.detail.trim();
  return detail.length > 0 ? detail : null;
};

const MESSAGES: Record<string, string> = {
  data_not_loaded: "The real data is not loaded yet.",
  data_store_not_configured: "Uploads and readings are not available yet. The database is not set up.",
  access_not_configured: "Sparky's sign-in is not set up yet. Try again later.",
  unauthorized: "Your sign-in has expired. Reload the page and sign in again.",
  data_unavailable: "The data could not be loaded. Check your connection and try again.",
  cross_origin: "Sparky refused a request from another site. Open sparky directly and try again.",
  bad_origin: "Sparky refused a request from another site. Open sparky directly and try again.",
  too_many_readings: "There are more readings than sparky reads at once. Try again later.",
};

/** What to tell the owner when the dataset request answers with an error status. */
export async function loadErrorMessage(response: Response): Promise<string> {
  const fallback = `The data could not be loaded (${response.status}).`;
  try {
    const body: unknown = await response.json();
    const code = codeOf(body);
    const mapped = code === null ? undefined : MESSAGES[code];
    if (mapped !== undefined) return mapped;
    return fallback;
  } catch {
    return fallback;
  }
}

/** A plain sentence for a refused upload, whatever the server or proxy sent back. */
export function uploadErrorMessage(status: number, body: unknown): string {
  const detail = detailOf(body);
  if (detail !== null) return detail;
  const code = codeOf(body);
  const mapped = code === null ? undefined : MESSAGES[code];
  if (mapped !== undefined) return mapped;
  if (status === 401) return MESSAGES.unauthorized ?? "Your sign-in has expired. Reload the page and sign in again.";
  if (status === 413) return "The file is too large. Split it into smaller files and try again.";
  if (status === 415) return "Sparky does not take that file type. Pick a CSV, zip, PDF or saved HTML page.";
  return `The upload failed (${status}). Check the file and try again.`;
}

export type IngestedFailure = { kind: "unavailable" } | { kind: "error"; message: string };

/** True when an answer is JSON. The local preview has no Worker, so its page answers /api/ingested with HTML. */
export function isJsonResponse(contentType: string | null): boolean {
  return contentType !== null && /^application\/json\b/i.test(contentType.trim());
}

/**
 * A 200 from /api/ingested that is not JSON. The local preview has no Worker, so there it means no uploaded
 * readings; anywhere else it is a proxy or sign-in page standing in for the data, and the owner must be told.
 */
export function nonJsonIngestedFailure(hostname: string): IngestedFailure {
  if (hostname === "localhost" || hostname === "127.0.0.1") return { kind: "unavailable" };
  return { kind: "error", message: "Uploaded readings answered with something other than data, so uploads are not shown." };
}

/** Classifies a failed /api/ingested response: no database yet is not an error, anything else is. */
export function ingestedFailure(status: number, body: unknown): IngestedFailure {
  const code = codeOf(body);
  if (status === 503 && code === "data_store_not_configured") return { kind: "unavailable" };
  if (status === 401) return { kind: "error", message: MESSAGES.unauthorized ?? "Your sign-in has expired. Reload the page and sign in again." };
  const detail = detailOf(body);
  if (detail !== null) return { kind: "error", message: detail };
  return { kind: "error", message: "Uploaded readings could not be loaded. Check your connection and try again." };
}

/**
 * What the Bills screen does with the answer to a remove. A bill already gone (removed elsewhere) reloads like a
 * removal; a refusal shows the Worker's own sentence, which says what to do.
 */
export function removeOutcome(status: number, body: unknown): { reload: true } | { reload: false; message: string } {
  if ((status >= 200 && status < 300) || (status === 404 && codeOf(body) === "not_found")) return { reload: true };
  return { reload: false, message: detailOf(body) ?? REMOVE_FAILED };
}
