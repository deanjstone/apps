import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

// R2's S3-compatible API — not Cloudflare's native `api.cloudflare.com` REST
// API, deliberately. A bucket-scoped R2 API token (Object Read permission)
// only works against the S3-compatible endpoint; against the native REST
// API it fails to authenticate (401/403) unless upgraded to an
// account-wide Admin token — a much broader credential than this read-only
// use case needs. Confirmed via Cloudflare's own troubleshooting docs
// (developers.cloudflare.com/r2/platform/troubleshooting/#object-level-api-tokens-fail-against-the-rest-api).

export interface R2RestConfig {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function createR2Client(config: R2RestConfig): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

export async function getR2ObjectText(
  client: S3Client,
  bucketName: string,
  key: string,
): Promise<string | null> {
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
    if (!response.Body) return null;
    return await response.Body.transformToString();
  } catch (err) {
    if (err instanceof Error && err.name === "NoSuchKey") return null;
    throw err;
  }
}
