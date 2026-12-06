import { PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getS3Client, getS3Bucket, isStorageConfigured } from "../config/storage.js";
import logger from "../config/logger.js";

const TAG = "[Storage]";

/**
 * Namespace every object under an optional, project-specific prefix so a shared
 * bucket can host multiple apps without key collisions. Stored keys remain
 * bare; the prefix is applied transparently at the S3 I/O boundary (here), so
 * upload and download stay in sync. Configure via S3_PREFIX (e.g. "searchcraft").
 */
function withPrefix(key: string): string {
  const prefix = (process.env.S3_PREFIX || "").replace(/^\/+|\/+$/g, "");
  return prefix ? `${prefix}/${key}` : key;
}

/**
 * Upload a buffer to storage. Returns the storage key.
 */
export async function uploadDocument(
  key: string,
  buffer: Buffer,
  contentType: string,
): Promise<string> {
  if (!isStorageConfigured()) {
    throw new Error("S3 storage is not configured. Set S3_ENDPOINT, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.");
  }

  const client = getS3Client();
  await client.send(
    new PutObjectCommand({
      Bucket: getS3Bucket(),
      Key: withPrefix(key),
      Body: buffer,
      ContentType: contentType,
    }),
  );
  logger.info(`${TAG} Uploaded to S3 — ${key} (${buffer.length} bytes)`);
  return key;
}

/**
 * Download a document from storage. Returns the buffer and content type.
 */
export async function downloadDocument(
  key: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!isStorageConfigured()) {
    throw new Error("S3 storage is not configured. Set S3_ENDPOINT, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.");
  }

  const client = getS3Client();
  const response = await client.send(
    new GetObjectCommand({ Bucket: getS3Bucket(), Key: withPrefix(key) }),
  );
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return {
    buffer: Buffer.concat(chunks),
    contentType: response.ContentType || "application/octet-stream",
  };
}

/**
 * Build the storage key for a document.
 */
export function buildDocumentKey(
  userId: string,
  orderId: string,
  docType: "label" | "invoice" | "manifest",
  ext = "pdf",
): string {
  return `documents/${userId}/${docType}/${orderId}.${ext}`;
}
