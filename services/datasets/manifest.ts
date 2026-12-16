// The manifest is the dataset's contract: what a version holds, how many rows and bytes, the
// checksum of every file, and the corpus time the snapshot was cut at. A consumer reads the
// manifest, pins `version`, and can cite exactly what it computed from.
import { createHash } from "node:crypto";

export type TableManifest = {
    name: string;
    file: string;
    url: string;
    rows: number;
    bytes: number;
    sha256: string;
    key: readonly string[];
    timestamp: string | null;
};

export type ChangesManifest = {
    from: string;
    to: string;
    file: string;
    url: string;
    rows: number;
    bytes: number;
    sha256: string;
    // What the changelog can and cannot see: upserts (updated rows) and inserts; a delete leaves
    // no row behind, so it is not in the delta.
    covers: "upserts-only";
};

export type Manifest = {
    version: string;
    createdAt: string;
    asOf: string;
    format: "ndjson.gz";
    tables: TableManifest[];
    totalRows: number;
    totalBytes: number;
    changes: ChangesManifest | null;
};

// `v20261211T014500Z`: UTC, second precision, fixed width, so the versions sort as strings and
// read as the moment they were cut.
export function versionAt(date = new Date()): string {
    return `v${date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`;
}

export const VERSION = /^v\d{8}T\d{6}Z(?:-\d+)?$/;

// One row as a JSON line. Dates become ISO strings, BigInts decimal strings, bytes base64: the
// JSON types a reader in any language understands, without losing information.
export function line(row: unknown): string {
    return JSON.stringify(row, (_key, value: unknown) => {
        if (value instanceof Date) return value.toISOString();
        if (typeof value === "bigint") return value.toString();
        if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
        return value;
    });
}

export function sha256(data: Uint8Array | string): string {
    return createHash("sha256").update(data).digest("hex");
}

export function summarize(tables: TableManifest[]): { totalRows: number; totalBytes: number } {
    return tables.reduce(
        (total, table) => ({ totalRows: total.totalRows + table.rows, totalBytes: total.totalBytes + table.bytes }),
        { totalRows: 0, totalBytes: 0 },
    );
}
