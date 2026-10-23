import path from "path"
import fs from "fs"

import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
export const s3 = new S3Client({
  region: "auto",
  endpoint: process.env.S3_ENDPOINT,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
});

const bucket = process.env.S3_BUCKET

export async function save(file) {
    try {
        const command = new PutObjectCommand( {
            Bucket: bucket,
            Key: path.basename(file),
            Body: fs.readFileSync(file),
            ContentType: "application/pdf"
        });
        await s3.send(command);
    } catch (error) {
        console.error("error uploading file to S3", error);
    }
}

export async function exists(key) {
    try {
        const command = new HeadObjectCommand({
            Bucket: bucket,
            Key: key
        });
        await s3.send(command);
        return true;
    } catch (error) {
        if (error.name === 'NotFound') {
            return false;
        }
        throw error;
    }
}
