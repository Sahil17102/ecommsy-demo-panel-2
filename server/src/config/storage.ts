import { S3Client } from "@aws-sdk/client-s3";
import logger from "./logger.js";

/**
 * S3-compatible client — works with AWS S3, Cloudflare R2, MinIO, etc.
 * Configure via env vars:
 *   S3_ENDPOINT        – e.g. https://<account>.r2.cloudflarestorage.com
 *   S3_REGION           – e.g. auto (R2) or ap-south-1 (AWS)
 *   S3_ACCESS_KEY_ID
 *   S3_SECRET_ACCESS_KEY
 *   S3_BUCKET           – bucket name for documents
 *
 * All env reads are deferred to first access so that dotenv.config() has
 * time to run before any value is captured.
 */

export function getS3Bucket(): string {
  return process.env.S3_BUCKET || "courier-documents";
}

export function isStorageConfigured(): boolean {
  return Boolean(
    process.env.S3_ENDPOINT &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY,
  );
}

let _client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!_client) {
    if (!isStorageConfigured()) {
      logger.warn("[Storage] S3 not configured — documents will not be persisted to cloud storage");
    }

    _client = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || "auto",
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
      },
      forcePathStyle: true, // Required for R2 / MinIO
    });
  }
  return _client;
}
