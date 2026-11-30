import "server-only";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { randomUUID } from "node:crypto";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
let cached: { client: S3Client; bucket: string } | null = null;

export function getCommunityStorage() {
  if (cached) return cached;
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  cached = {
    client: new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
    bucket,
  };
  return cached;
}

export async function createPrivateImageUpload(contentType: string, size: number, uploadId: string) {
  const storage = getCommunityStorage();
  if (!storage) throw new Error("Community image storage is not configured.");
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(contentType) || !Number.isInteger(size) || size < 1 || size > MAX_IMAGE_BYTES) {
    throw new Error("Unsupported image type or size.");
  }
  const key = `quarantine/${randomUUID()}`;
  const signed = await createPresignedPost(storage.client, {
    Bucket: storage.bucket,
    Key: key,
    Expires: 600,
    Fields: { "Content-Type": contentType, "x-amz-meta-upload-id": uploadId },
    Conditions: [["content-length-range", 1, MAX_IMAGE_BYTES], ["eq", "$Content-Type", contentType], ["eq", "$x-amz-meta-upload-id", uploadId]],
  });
  return { ...signed, key };
}

export async function readPrivateImage(key: string) {
  const storage = getCommunityStorage();
  if (!storage) throw new Error("Community image storage is not configured.");
  const head = await storage.client.send(new HeadObjectCommand({ Bucket: storage.bucket, Key: key }));
  if (!head.ContentLength || head.ContentLength > MAX_IMAGE_BYTES) throw new Error("Uploaded image exceeds the allowed size.");
  const response = await storage.client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: key }));
  if (!response.Body) throw new Error("Uploaded image could not be read.");
  return Buffer.from(await response.Body.transformToByteArray());
}

export async function writePrivateImage(key: string, body: Buffer, contentType = "image/webp") {
  const storage = getCommunityStorage();
  if (!storage) throw new Error("Community image storage is not configured.");
  await storage.client.send(new PutObjectCommand({ Bucket: storage.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "private, no-store" }));
}

export async function removePrivateImage(key: string) {
  const storage = getCommunityStorage();
  if (!storage) return;
  await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }));
}

/** Strict variant for privacy deletion: never report success while an object remains configured but unreachable. */
export async function removePrivateImageForDeletion(key: string) {
  const storage = getCommunityStorage();
  if (!storage) throw new Error("PRIVATE_STORAGE_UNAVAILABLE");
  await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }));
}

export function privateImageObjectKey() {
  return `quarantine/normalized/${randomUUID()}.webp`;
}
