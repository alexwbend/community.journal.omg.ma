// Archives the PDF of every stored bill that is not in R2 yet: downloads it from sgg.gov.ma and
// saves it under `bills/<kind>/…` (legislation.ts), then queues its text layer for the reading
// pass again (it sets the bill to waiting while it has no PDF; back to pending once there is
// one). Runs after the bills' listing pass (bills.ts), in the `sgg.gov.ma` DAG, and mirrors what
// the issues' archive pass does for the gazette. Running it twice is harmless: stored PDFs are
// skipped and R2 decides what is left, so a pass interrupted mid-run repeats only the
// interrupted downloads — that, and the listing's reconcile, is what makes the source resumable.
//
//   bun run sources/sgg.gov.ma/bills-archive.ts [parliament|government|impact|council]   (all kinds when omitted)
import db from "../../services/database"
import { exists, save } from "../../services/storage"
import { KIND_NAMES, isKind, key, type Kind } from "./legislation"

const CONCURRENCY = Number(process.env.BILLS_ARCHIVE_CONCURRENCY ?? 3)

// The file is not on sgg.gov.ma: a 404, or an HTML page served with a 200.
class Missing extends Error {}

// sgg.gov.ma throttles bursts of downloads with 503s and dropped connections: retry those with
// a growing pause. A missing file is not retried.
async function download(source: string, attempts = 5): Promise<Uint8Array> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(source, { signal: AbortSignal.timeout(5 * 60_000) })
            if (response.status === 404) throw new Missing(`${source}: 404`)
            if (!response.ok) throw new Error(`${source}: ${response.status}`)
            const body = new Uint8Array(await response.arrayBuffer())
            if (!isPdf(body)) throw new Missing(`${source} is not a PDF (${response.headers.get("content-type")}, ${body.length} bytes)`)
            return body
        } catch (error) {
            if (error instanceof Missing || attempt >= attempts) throw error
            await Bun.sleep(attempt * 30_000)
        }
    }
}

function isPdf(body: Uint8Array): boolean {
    return body.length > 4 && Buffer.from(body.subarray(0, 1024)).includes("%PDF")
}

// Runs `task` over `items`, `concurrency` at a time.
async function pool<T>(items: T[], concurrency: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}

async function archive(kinds: Kind[]): Promise<number> {
    const bills = await db.bill.findMany({
        where: { kind: { in: kinds } },
        select: { kind: true, path: true, url: true },
        orderBy: { seenAt: "desc" },
    })
    let uploaded = 0
    const missing: string[] = []
    const failed: string[] = []

    await pool(bills, CONCURRENCY, async (bill) => {
        const target = key(bill.kind as Kind, bill.path)
        try {
            if (await exists(target)) return
            await save(target, await download(bill.url))
            // The reading pass set the bill to waiting while it had no PDF: queue it again.
            await db.bill.update({
                where: { kind_path: { kind: bill.kind, path: bill.path } },
                data: { readingState: "pending" },
            })
            uploaded++
            console.log(`sgg.gov.ma bills: archived ${target}`)
        } catch (error) {
            if (error instanceof Missing) missing.push(target)
            else {
                failed.push(target)
                console.error(`sgg.gov.ma bills: ${target}: ${(error as Error).message}`)
            }
        }
    })

    console.log(
        `sgg.gov.ma bills: ${uploaded} archived, ${missing.length} missing on sgg.gov.ma, ` +
            `${failed.length} failed, ${bills.length} bills`,
    )
    if (missing.length) console.log(`sgg.gov.ma bills: missing ${missing.join(", ")}`)
    return failed.length
}

const requested = process.argv.slice(2)
if (requested.some((kind) => !isKind(kind))) {
    console.error(`Usage: bun run sources/sgg.gov.ma/bills-archive.ts [${KIND_NAMES.join("|")}]`)
    process.exit(2)
}

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported.
const failures = await archive(requested.length ? (requested as Kind[]) : KIND_NAMES)
await db.$disconnect()
process.exit(failures ? 1 : 0)
