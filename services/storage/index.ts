import { randomUUID } from "node:crypto";
import { S3Client, HeadObjectCommand, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";

// Cloudflare R2, through its S3-compatible API. Configured by the R2_* variables of secrets/api*.env.
export const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});

const bucket = process.env.R2_BUCKET_NAME!;

export async function save(
  key: string,
  body: Buffer | Uint8Array,
  contentType = "application/pdf",
): Promise<void> {
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
  });
  await s3.send(command);
}

export async function exists(key: string): Promise<boolean> {
  try {
    const command = new HeadObjectCommand({
      Bucket: bucket,
      Key: key
    });
    await s3.send(command);
    return true;
  } catch (error: any) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
      return false;
    }
    throw error;
  }
}

// A whole stored object.
export async function read(key: string): Promise<Uint8Array> {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  const object = await s3.send(command);
  if (!object.Body) throw new Error(`No body for ${key}`);
  return object.Body.transformToByteArray();
}

// Public URL of a key: under R2_PUBLIC_URL when set, otherwise the bare key.
export function url(key: string): string {
  const base = process.env.R2_PUBLIC_URL;
  return base ? new URL(key, base.endsWith("/") ? base : `${base}/`).toString() : key;
}

// Stores an uploaded file under `folder` with a random name and returns its URL.
export async function uploadFile(
  body: Buffer | Uint8Array,
  folder: string,
  contentType: string,
  extension: string,
): Promise<string> {
  const key = `${folder}/${randomUUID()}${extension ? `.${extension}` : ""}`;
  await save(key, body, contentType);
  return url(key);
}

const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "text/plain": "txt",
  "application/json": "json",
};

export function mimeToExtension(mimetype: string): string {
  return extensions[mimetype] ?? "";
}
