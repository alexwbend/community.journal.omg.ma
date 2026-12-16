// Publish a corpus dataset. Run with the corpus DATABASE_URL in the environment:
//
//   DATABASE_URL=postgresql://… tsx datasets/publish.ts
//   DATABASE_URL=… tsx datasets/publish.ts --tables=entries,issues --storage=local --dir=/tmp/datasets
//
// The R2 driver is the default (the corpus bucket); `--storage=local` writes a directory instead.
import { publish } from "../services/datasets/publish";
import { TABLES } from "../services/datasets/tables";

const args = process.argv.slice(2);

function option(name: string): string | undefined {
    const prefix = `--${name}=`;
    return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function flag(name: string): boolean {
    return args.includes(`--${name}`);
}

if (flag("help")) {
    console.log(`publish a corpus dataset

  --tables=a,b     tables to export (default: the research set)
  --version=v...   the version name (default: now, UTC)
  --storage=local  write to a directory instead of the corpus bucket
  --dir=...        the directory (with --storage=local; default .datasets)
  --prefix=...     the bucket prefix (default corpus)
  --no-changes     do not write a changelog against the previous version

tables: ${TABLES.map((table) => table.name).join(", ")}`);
    process.exit(0);
}

if (option("storage")) process.env.DATASETS_STORAGE = option("storage");
if (option("dir")) process.env.DATASETS_DIR = option("dir");
if (option("prefix")) process.env.DATASETS_PREFIX = option("prefix");

const manifest = await publish({
    tables: option("tables")?.split(",").map((name) => name.trim()).filter(Boolean),
    version: option("version"),
    changes: !flag("no-changes"),
    progress: (table, rows) => console.error(`  ${table}: ${rows} rows`),
});

console.error(`published ${manifest.version} (as of ${manifest.asOf})`);
console.log(JSON.stringify({ version: manifest.version, asOf: manifest.asOf, totalRows: manifest.totalRows, totalBytes: manifest.totalBytes, changes: manifest.changes?.file ?? null }, null, 2));
