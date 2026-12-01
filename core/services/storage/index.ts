// Object storage: Cloudflare R2, through Bun's S3 client. Configured by the R2_* variables.
import { S3Client } from "bun"

const storage = new S3Client({
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket: process.env.R2_BUCKET_NAME,
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
})

export function exists(key: string): Promise<boolean> {
    return storage.exists(key)
}

export async function save(key: string, body: Uint8Array, type = "application/pdf"): Promise<void> {
    await storage.write(key, body, { type })
}
