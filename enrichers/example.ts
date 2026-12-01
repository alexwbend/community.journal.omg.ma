// Example enricher. Replace it with the project's own: it picks items whose exampleState
// is pending (or error with attempts left), works out something about each, and writes
// it back. Its run mode comes from EXAMPLE_ONCE (see services/stage).
import db from "../services/database"
import { runStage } from "../services/stage"

const BATCH = Number(process.env.EXAMPLE_BATCH ?? 50)
const MAX_ATTEMPTS = Number(process.env.EXAMPLE_MAX_ATTEMPTS ?? 3)

// The real work goes here: a lookup, a fetch, a classification. Throw to mark the item
// as failed; it is retried on later batches until MAX_ATTEMPTS.
async function enrich(id: bigint): Promise<string> {
    return id % 2n === 0n ? "even" : "odd"
}

async function batch(): Promise<number> {
    const items = await db.item.findMany({
        where: {
            OR: [{ exampleState: "pending" }, { exampleState: "error", exampleAttempts: { lt: MAX_ATTEMPTS } }],
        },
        orderBy: { id: "asc" },
        take: BATCH,
        select: { id: true },
    })

    for (const { id } of items) {
        try {
            const value = await enrich(id)
            await db.item.update({
                where: { id },
                data: { exampleState: "ok", exampleValue: value, exampleError: null },
            })
        } catch (error) {
            await db.item.update({
                where: { id },
                data: {
                    exampleState: "error",
                    exampleAttempts: { increment: 1 },
                    exampleError: String(error).slice(0, 200),
                },
            })
        }
    }
    return items.length
}

await runStage("EXAMPLE", batch)
await db.$disconnect()
