// Example source (ingestion). Replace it with the project's own: code that reads an
// external input and stores what it finds.
//
// Each pass continues from this source's cursor, stores up to SOURCE_BATCH new items,
// advances the cursor in the same transaction, and exits. The `source` DAG starts the
// next pass a minute later and restarts it after a crash. Running it twice is harmless:
// createMany skips ids it already has.
import db from "../../services/database"

const NAME = "example"
const BATCH = Number(process.env.SOURCE_BATCH ?? 100)

const cursor = await db.cursor.findUnique({ where: { source: NAME } })
const from = (cursor?.position ?? 0n) + 1n
const to = from + BigInt(BATCH) - 1n
const ids = Array.from({ length: BATCH }, (_, i) => from + BigInt(i))

await db.$transaction([
    db.item.createMany({ data: ids.map((id) => ({ id })), skipDuplicates: true }),
    db.cursor.upsert({
        where: { source: NAME },
        create: { source: NAME, position: to },
        update: { position: to },
    }),
])

console.log(`source ${NAME}: stored items ${from}–${to}`)
await db.$disconnect()
