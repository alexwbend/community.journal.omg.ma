// Publishing a corpus dataset: one immutable version of the selected tables, gzipped NDJSON, with
// a manifest and (when a previous version exists) a changelog of what moved between the two.
//
// The snapshot is cut at `asOf`, one millisecond past the newest timestamp among the selected
// tables when publishing starts (an exclusive bound): a row stamped after it is left out of this
// version rather than half-written into it. A row updated while the export runs has a newer
// timestamp and is therefore absent from this version too; it appears in the next one. The
// changelog follows the same timestamps, so it sees inserts and updates, never a delete (a deleted
// row leaves nothing to read).
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { createGzip } from "node:zlib";
import database from "../database";
import { DEFAULT_TABLES, tableByName, type Table } from "./tables";
import { datasetStore, type DatasetStore } from "./store";
import { line, sha256, summarize, versionAt, VERSION, type ChangesManifest, type Manifest, type TableManifest } from "./manifest";

const BATCH = 1000;

export type PublishOptions = {
    tables?: readonly string[];
    version?: string;
    store?: DatasetStore;
    changes?: boolean;
    progress?: (table: string, rows: number) => void;
};

type Row = Record<string, unknown>;

function delegate(table: Table): {
    findMany: (args: Record<string, unknown>) => Promise<Row[]>;
    aggregate: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
} {
    const model = (database as unknown as Record<string, unknown>)[table.model];
    if (!model) throw new Error(`No model "${table.model}" for table "${table.name}".`);
    return model as ReturnType<typeof delegate>;
}

function selected(names: readonly string[] | undefined): Table[] {
    if (!names?.length) return [...DEFAULT_TABLES];
    return names.map((name) => {
        const table = tableByName(name);
        if (!table) throw new Error(`Unknown table "${name}".`);
        return table;
    });
}

// The newest timestamp of the selected tables, plus one millisecond: the exclusive upper bound of
// the snapshot. A version holds rows stamped before `asOf`; the next version's changelog starts at
// it. (The bound is exclusive because Postgres keeps microseconds a JS Date cannot, so a row at
// the newest timestamp must not fall on both sides of the cut.)
async function asOfFor(tables: readonly Table[]): Promise<Date> {
    let newest: Date | undefined;
    for (const table of tables) {
        if (!table.timestamp) continue;
        const result = await delegate(table).aggregate({ _max: { [table.timestamp]: true } });
        const value = (result._max as Record<string, Date | null> | undefined)?.[table.timestamp];
        if (value && (!newest || value > newest)) newest = value;
    }
    return newest ? new Date(newest.getTime() + 1) : new Date();
}

// The cursor of a row, as Prisma's unique input spells it: the field itself for a single-field
// id, the compound object (fields joined by "_" in schema order) for a table keyed by several.
function cursorFor(table: Table, row: Row): Row {
    if (table.key.length === 1) return { [table.key[0]!]: row[table.key[0]!] };
    return { [table.key.join("_")]: Object.fromEntries(table.key.map((field) => [field, row[field]])) };
}

// Every row of a table, in primary-key order, one keyset page at a time: the pipeline may write
// while a dataset is exported, and a cursor does not shift under it the way an offset does.
async function* rows(table: Table, where: Row = {}): AsyncGenerator<Row> {
    const model = delegate(table);
    let cursor: Row | undefined;
    for (;;) {
        const batch = await model.findMany({
            where,
            orderBy: table.key.map((field) => ({ [field]: "asc" })),
            take: BATCH,
            ...(cursor ? { cursor, skip: 1 } : {}),
        });
        if (batch.length === 0) return;
        for (const row of batch) yield row;
        cursor = cursorFor(table, batch[batch.length - 1]!);
        if (batch.length < BATCH) return;
    }
}

async function gzip(lines: AsyncIterable<string>): Promise<Buffer> {
    return buffer(Readable.from(lines).pipe(createGzip()));
}

async function writeTable(store: DatasetStore, version: string, table: Table, where: Row, progress?: PublishOptions["progress"]): Promise<TableManifest> {
    let count = 0;
    const body = await gzip(
        (async function* () {
            for await (const row of rows(table, where)) {
                count += 1;
                if (count % BATCH === 0) progress?.(table.name, count);
                yield `${line(row)}\n`;
            }
        })(),
    );
    const file = `${table.name}.ndjson.gz`;
    const key = `${version}/${file}`;
    await store.put(key, body, "application/gzip");
    progress?.(table.name, count);
    return {
        name: table.name,
        file,
        url: store.url(key),
        rows: count,
        bytes: body.byteLength,
        sha256: sha256(body),
        key: table.key,
        timestamp: table.timestamp,
    };
}

async function writeChanges(store: DatasetStore, previous: Manifest, version: string, asOf: Date, tables: readonly Table[]): Promise<ChangesManifest | null> {
    const from = new Date(previous.asOf);
    const selectedTables = tables.filter((table) => table.timestamp && previous.tables.some((entry) => entry.name === table.name));
    if (selectedTables.length === 0) return null;

    let count = 0;
    const body = await gzip(
        (async function* () {
            for (const table of selectedTables) {
                const where = { [table.timestamp!]: { gte: from, lt: asOf } };
                for await (const row of rows(table, where)) {
                    count += 1;
                    yield `${line({ table: table.name, op: "upsert", row })}\n`;
                }
            }
        })(),
    );
    const file = `changes/${previous.version}..${version}.ndjson.gz`;
    await store.put(file, body, "application/gzip");
    return {
        from: previous.version,
        to: version,
        file,
        url: store.url(file),
        rows: count,
        bytes: body.byteLength,
        sha256: sha256(body),
        covers: "upserts-only",
    };
}

// A manifest by key, or null when the store has nothing there (the api answers 404, not 500).
export async function readManifest(store: DatasetStore, key = "latest.json"): Promise<Manifest | null> {
    if (!(await store.exists(key))) return null;
    return JSON.parse(Buffer.from(await store.get(key)).toString("utf8")) as Manifest;
}

async function freeVersion(store: DatasetStore, wanted: string): Promise<string> {
    let version = wanted;
    for (let suffix = 2; await store.exists(`${version}/manifest.json`); suffix += 1) {
        version = `${wanted}-${suffix}`;
    }
    return version;
}

export async function publish(options: PublishOptions = {}): Promise<Manifest> {
    const store = options.store ?? datasetStore();
    const tables = selected(options.tables);
    const asOf = await asOfFor(tables);
    const wanted = options.version ?? versionAt();
    if (!VERSION.test(wanted)) throw new Error(`Invalid dataset version "${wanted}".`);
    const version = await freeVersion(store, wanted);

    // The previous version is read before this one is written: it is the latest published then.
    const previous = options.changes === false ? null : await readManifest(store);

    const manifests: TableManifest[] = [];
    for (const table of tables) {
        const where = table.timestamp ? { [table.timestamp]: { lt: asOf } } : {};
        manifests.push(await writeTable(store, version, table, where, options.progress));
    }

    const changes = previous && options.changes !== false ? await writeChanges(store, previous, version, asOf, tables) : null;
    const manifest: Manifest = {
        version,
        createdAt: new Date().toISOString(),
        asOf: asOf.toISOString(),
        format: "ndjson.gz",
        tables: manifests,
        ...summarize(manifests),
        changes,
    };

    await store.put(`${version}/manifest.json`, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), "application/json");
    await store.put("latest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), "application/json");
    return manifest;
}
