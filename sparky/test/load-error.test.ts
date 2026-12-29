import { describe, expect, it } from "vitest";
import { ingestedFailure, isJsonResponse, loadErrorMessage, nonJsonIngestedFailure, uploadErrorMessage } from "../src/app/load-error.ts";

describe("loadErrorMessage", () => {
  it("says plainly that the real data is not loaded", async () => {
    const response = Response.json({ error: "data_not_loaded" }, { status: 503 });
    expect(await loadErrorMessage(response)).toBe("The real data is not loaded yet.");
  });

  it("maps known error codes to plain sentences, never the raw code", async () => {
    const response = Response.json({ error: "data_store_not_configured" }, { status: 503 });
    const message = await loadErrorMessage(response);
    expect(message).toBe("Uploads and readings are not available yet. The database is not set up.");
    expect(message).not.toContain("data_store_not_configured");
  });

  it.each([
    ["access_not_configured", "Sparky's sign-in is not set up yet. Try again later."],
    ["data_unavailable", "The data could not be loaded. Check your connection and try again."],
  ])("maps %s plainly", async (code, expected) => {
    expect(await loadErrorMessage(Response.json({ error: code }, { status: 503 }))).toBe(expected);
  });

  it.each([new Response("<html>", { status: 503 }), Response.json(null, { status: 503 })])(
    "otherwise reports the status",
    async (response) => {
      expect(await loadErrorMessage(response)).toBe("The data could not be loaded (503).");
    },
  );
});

describe("uploadErrorMessage", () => {
  it("prefers a plain detail from the server", () => {
    expect(uploadErrorMessage(422, { error: "unreadable_export", detail: "The Emporia export has no readings in it." })).toBe(
      "The Emporia export has no readings in it.",
    );
  });

  it("never shows a raw error code", () => {
    const message = uploadErrorMessage(503, { error: "data_store_not_configured" });
    expect(message).toBe("Uploads and readings are not available yet. The database is not set up.");
    expect(message).not.toContain("_");
  });

  it("falls back to a plain sentence with what to do", () => {
    expect(uploadErrorMessage(500, null)).toBe("The upload failed (500). Check the file and try again.");
    expect(uploadErrorMessage(413, {})).toBe("The file is too large. Split it into smaller files and try again.");
  });
});

describe("ingestedFailure", () => {
  it("treats no database yet as nothing to merge, so the seed stays", () => {
    expect(ingestedFailure(503, { error: "data_store_not_configured" })).toEqual({ kind: "unavailable" });
  });

  it("reports any other failure plainly instead of showing old figures silently", () => {
    const failure = ingestedFailure(500, { status: 500 });
    expect(failure.kind).toBe("error");
    if (failure.kind === "error") expect(failure.message).toContain("could not be loaded");
  });
});

describe("the uploaded-readings answer without the Worker", () => {
  it("treats an HTML answer from the local preview as no uploaded readings", () => {
    expect(isJsonResponse("text/html; charset=utf-8")).toBe(false);
    expect(isJsonResponse(null)).toBe(false);
  });

  it("accepts a JSON answer from the Worker", () => {
    expect(isJsonResponse("application/json")).toBe(true);
    expect(isJsonResponse("application/json; charset=utf-8")).toBe(true);
  });
});

describe("nonJsonIngestedFailure", () => {
  it("says nothing is wrong on the local preview, which has no Worker", () => {
    expect(nonJsonIngestedFailure("localhost")).toEqual({ kind: "unavailable" });
  });

  it("tells the owner when a deployed page answers /api/ingested with something other than data", () => {
    const failure = nonJsonIngestedFailure("sparky.example.invalid");
    expect(failure).toEqual({ kind: "error", message: "Uploaded readings answered with something other than data, so uploads are not shown." });
  });
});
