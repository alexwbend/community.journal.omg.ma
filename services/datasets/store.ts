// Where a published dataset lives: the corpus bucket (R2) in production, a directory on disk for
// development and tests. One interface, so the publisher and the api read the same manifests
// whichever is configured.
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { s3, url as publicUrl } from "../storage";

export interface DatasetStore {
    put(key: string, body: Uint8Array, contentType?: string): Promise<void>;
    get(key: string): Promise<Uint8Array>;
    exists(key: string): Promise<boolean>;
    list(prefix: string): Promise<string[]>;
    remove(key: string): Promise<void>;
    url(key: string): string;
}

export class LocalDatasetStore implements DatasetStore {
    constructor(readonly root: string) {}

    private path(key: string) {
        return join(this.root, key);
    }

    async put(key: string, body: Uint8Array): Promise<void> {
        const path = this.path(key);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, body);
    }

    async get(key: string): Promise<Uint8Array> {
        return readFile(this.path(key));
    }

    async exists(key: string): Promise<boolean> {
        try {
            await stat(this.path(key));
            return true;
        } catch {
            return false;
        }
    }

    async list(prefix: string): Promise<string[]> {
        const root = this.root;
        const keys: string[] = [];
        async function walk(directory: string): Promise<void> {
            let entries;
            try {
                entries = await readdir(directory, { withFileTypes: true });
            } catch {
                return;
            }
            for (const entry of entries) {
                const path = join(directory, entry.name);
                if (entry.isDirectory()) await walk(path);
                else keys.push(relative(root, path));
            }
        }
        await walk(prefix ? join(root, prefix) : root);
        return keys.sort();
    }

    async remove(key: string): Promise<void> {
        await rm(this.path(key), { force: true });
    }

    url(key: string): string {
        return this.path(key);
    }
}

export class R2DatasetStore implements DatasetStore {
    constructor(
        readonly prefix = "corpus",
        readonly bucket = process.env.R2_BUCKET_NAME!,
    ) {}

    private key(key: string) {
        return `${this.prefix}/${key}`;
    }

    async put(key: string, body: Uint8Array, contentType = "application/octet-stream"): Promise<void> {
        await s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.key(key), Body: body, ContentType: contentType }));
    }

    async get(key: string): Promise<Uint8Array> {
        const object = await s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
        if (!object.Body) throw new Error(`No body for ${this.key(key)}`);
        return object.Body.transformToByteArray();
    }

    async exists(key: string): Promise<boolean> {
        try {
            await s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(key), Range: "bytes=0-0" }));
            return true;
        } catch (error) {
            const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
            if (status === 404) return false;
            throw error;
        }
    }

    async list(prefix: string): Promise<string[]> {
        const keys: string[] = [];
        let token: string | undefined;
        do {
            const page = await s3.send(
                new ListObjectsV2Command({ Bucket: this.bucket, Prefix: this.key(prefix), ContinuationToken: token }),
            );
            for (const object of page.Contents ?? []) {
                if (object.Key) keys.push(object.Key.slice(this.prefix.length + 1));
            }

            token = page.IsTruncated ? page.NextContinuationToken : undefined;
        } while (token);
        return keys.sort();
    }

    async remove(key: string): Promise<void> {
        await s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.key(key) }));
    }

    url(key: string): string {
        return publicUrl(this.key(key));
    }
}

// DATASETS_STORAGE picks the driver: `local` (with DATASETS_DIR) for development and tests, the
// corpus bucket otherwise. DATASETS_PREFIX keeps test datasets out of the production prefix.
export function datasetStore(): DatasetStore {
    if (process.env.DATASETS_STORAGE === "local") {
        return new LocalDatasetStore(process.env.DATASETS_DIR ?? ".datasets");
    }
    return new R2DatasetStore(process.env.DATASETS_PREFIX ?? "corpus");
}
