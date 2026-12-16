import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { line, sha256, summarize, versionAt, VERSION } from "./manifest";
import { LocalDatasetStore } from "./store";

test("a version is UTC, fixed width and sorts as a string", () => {
    assert.equal(versionAt(new Date("2026-12-11T01:45:00.000Z")), "v20261211T014500Z");
    assert.ok(VERSION.test("v20261211T014500Z"));
    assert.ok(VERSION.test("v20261211T014500Z-2"));
    assert.ok(!VERSION.test("v2026-12-11"));
    assert.ok(versionAt(new Date("2026-12-11T01:45:00Z")) < versionAt(new Date("2026-12-11T01:45:01Z")));
});

test("a row keeps the types JSON drops", () => {
    const row = { date: new Date("2026-12-11T00:00:00.000Z"), big: 9007199254740993n, bytes: new Uint8Array([1, 2, 3]), plain: "ok" };
    assert.deepEqual(JSON.parse(line(row)), {
        date: "2026-12-11T00:00:00.000Z",
        big: "9007199254740993",
        bytes: "AQID",
        plain: "ok",
    });
});

test("checksums and totals are deterministic", () => {
    assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.deepEqual(
        summarize([
            { name: "a", file: "a", url: "a", rows: 2, bytes: 10, sha256: "", key: ["id"], timestamp: null },
            { name: "b", file: "b", url: "b", rows: 3, bytes: 5, sha256: "", key: ["id"], timestamp: null },
        ]),
        { totalRows: 5, totalBytes: 15 },
    );
});

test("the local store round-trips and lists keys", async () => {
    const root = await mkdtemp(join(tmpdir(), "datasets-"));
    try {
        const store = new LocalDatasetStore(root);
        assert.equal(await store.exists("a/manifest.json"), false);
        await store.put("a/manifest.json", Buffer.from("{}"));
        await store.put("b/data.ndjson.gz", Buffer.from("x"));
        assert.equal(await store.exists("a/manifest.json"), true);
        assert.equal(Buffer.from(await store.get("a/manifest.json")).toString(), "{}");
        assert.deepEqual(await store.list("a"), ["a/manifest.json"]);
        assert.deepEqual(await store.list(""), ["a/manifest.json", "b/data.ndjson.gz"]);
        await store.remove("b/data.ndjson.gz");
        assert.equal(await store.exists("b/data.ndjson.gz"), false);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

// Against a real database: the export reads it through the same Prisma client the api uses.
//   DATABASE_URL=postgresql://… npm run test:integration
const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set: the export test needs a migrated database.";

test("a published version carries every row of its table, and a second version a changelog", { skip }, async () => {
    const { publish } = await import("./publish");
    const database = (await import("../database")).default;
    const root = await mkdtemp(join(tmpdir(), "datasets-"));
    try {
        const store = new LocalDatasetStore(root);
        const first = await publish({ tables: ["rule-documents"], store, version: "v20261211T000000Z" });
        const rows = await database.ruleDocument.count();
        assert.ok(rows > 0, "the table the test reads is not empty");
        assert.equal(first.tables[0]?.rows, rows);
        assert.equal(first.totalRows, rows);
        const exported = gunzipSync(await store.get(`${first.version}/rule-documents.ndjson.gz`)).toString().trim();
        assert.equal(exported === "" ? 0 : exported.split("\n").length, rows);

        const second = await publish({ tables: ["rule-documents"], store, version: "v20261211T000100Z" });
        assert.equal(second.changes?.from, first.version);
        assert.equal(second.changes?.to, second.version);
        assert.equal(second.changes?.rows, 0);
        assert.equal((await store.get(`${second.version}/manifest.json`)).byteLength > 0, true);
    } finally {
        await database.$disconnect();
        await rm(root, { recursive: true, force: true });
    }
});
