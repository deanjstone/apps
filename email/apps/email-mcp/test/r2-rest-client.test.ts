import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createR2Client, getR2ObjectText } from "../src/r2-rest-client.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createR2Client", () => {
  it("points at the account's R2 S3-compatible endpoint", async () => {
    const client = createR2Client({
      accountId: "acct123",
      bucketName: "my-bucket",
      accessKeyId: "AKID",
      secretAccessKey: "SECRET",
    });
    const config = await client.config.endpoint?.();
    expect(config?.hostname).toBe("acct123.r2.cloudflarestorage.com");
  });
});

describe("getR2ObjectText", () => {
  it("sends a GetObjectCommand with the right bucket/key and returns the body text", async () => {
    const client = new S3Client({ region: "auto", endpoint: "https://example.r2.cloudflarestorage.com" });
    const sendSpy = vi.spyOn(client, "send").mockImplementation(async (command) => {
      expect(command).toBeInstanceOf(GetObjectCommand);
      expect((command as GetObjectCommand).input).toEqual({ Bucket: "my-bucket", Key: "messages/abc.eml" });
      return { Body: { transformToString: async () => "raw mime content" } } as never;
    });

    const text = await getR2ObjectText(client, "my-bucket", "messages/abc.eml");

    expect(text).toBe("raw mime content");
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });

  it("returns null when the object doesn't exist", async () => {
    const client = new S3Client({ region: "auto", endpoint: "https://example.r2.cloudflarestorage.com" });
    vi.spyOn(client, "send").mockImplementation(async () => {
      const err = new Error("The specified key does not exist.");
      err.name = "NoSuchKey";
      throw err;
    });

    const text = await getR2ObjectText(client, "my-bucket", "messages/missing.eml");
    expect(text).toBeNull();
  });
});
