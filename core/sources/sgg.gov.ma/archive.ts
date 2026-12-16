// Archives the PDF of every stored issue whose archive state says it is not in R2: downloads it
// from sgg.gov.ma and saves it under `<language>/<number>.pdf` (editions.ts). Runs after the
// listing pass, in the `sgg.gov.ma` DAG. Running it twice is harmless: a stored PDF is skipped.
//
// The state is persisted on the issue (archiveState: pending → stored | missing | error), so a
// stored PDF is not checked against R2 again every day; a missing one is retried weekly, a
// failed one daily (up to SGG_ARCHIVE_MAX_ATTEMPTS), and inspection sets it back to pending when
// it finds no PDF (so a lost object heals).
import db from "../../services/database"
import { exists, save } from "../../services/storage"
import { EDITION_KEYS, isEdition, key, type Edition } from "./editions"

const SITE = "https://www.sgg.gov.ma"
const CONCURRENCY = Number(process.env.SGG_ARCHIVE_CONCURRENCY ?? 4)
const MAX_ATTEMPTS = Number(process.env.SGG_ARCHIVE_MAX_ATTEMPTS ?? 3)
// A failed download waits a day, a file the site does not have waits a week.
const RETRY_MS = Number(process.env.SGG_ARCHIVE_RETRY_HOURS ?? 24) * 3_600_000
const MISSING_RETRY_MS = Number(process.env.SGG_ARCHIVE_MISSING_HOURS ?? 168) * 3_600_000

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

async function archive(language: Edition): Promise<number> {
    const now = Date.now()
    // Only what the state says is worth another look: never tried, failed recently enough,
    // missing long enough. A stored PDF is not even asked about.
    const issues = await db.issue.findMany({
        where: {
            language,
            OR: [
                { archiveState: "pending" },
                {
                    archiveState: "error",
                    archiveAttempts: { lt: MAX_ATTEMPTS },
                    OR: [{ archivedAt: null }, { archivedAt: { lt: new Date(now - RETRY_MS) } }],
                },
                { archiveState: "missing", archivedAt: { lt: new Date(now - MISSING_RETRY_MS) } },
            ],
        },
        select: { number: true, url: true },
        orderBy: { date: "desc" },
    })
    let uploaded = 0
    let already = 0
    const missing: string[] = []
    const failed: string[] = []
    const where = (number: string) => ({ language_number: { language, number } })

    await pool(issues, CONCURRENCY, async (issue) => {
        const target = key(language, issue.number)
        try {
            if (await exists(target)) {
                // Already in R2 (the first pass after the state was added, or another writer):
                // record it and stop asking.
                await db.issue.update({ where: where(issue.number), data: { archiveState: "stored", archiveError: null, archivedAt: new Date() } })
                already++
                return
            }
            await save(target, await download(new URL(issue.url, SITE).toString()))
            // The inspection enricher set the issue to waiting while it had no PDF: queue it again.
            await db.issue.update({
                where: where(issue.number),
                data: { inspectionState: "pending", archiveState: "stored", archiveError: null, archivedAt: new Date() },
            })
            uploaded++
            console.log(`sgg.gov.ma ${language}: archived ${target}`)
        } catch (error) {
            if (error instanceof Missing) {
                missing.push(issue.number)
                await db.issue.update({
                    where: where(issue.number),
                    data: { archiveState: "missing", archiveAttempts: { increment: 1 }, archivedAt: new Date() },
                })
            } else {
                failed.push(issue.number)
                console.error(`sgg.gov.ma ${language}: ${target}: ${(error as Error).message}`)
                await db.issue.update({
                    where: where(issue.number),
                    data: {
                        archiveState: "error",
                        archiveAttempts: { increment: 1 },
                        archiveError: String(error).slice(0, 200),
                        archivedAt: new Date(),
                    },
                })
            }
        }
    })

    console.log(
        `sgg.gov.ma ${language}: ${uploaded} archived, ${already} already stored, ${missing.length} missing on sgg.gov.ma, ` +
            `${failed.length} failed, ${issues.length} checked`,
    )
    if (missing.length) console.log(`sgg.gov.ma ${language}: missing ${missing.join(", ")}`)
    return failed.length
}

const requested = process.argv[2]
if (requested !== undefined && !isEdition(requested)) {
    console.error(`Usage: bun run sources/sgg.gov.ma/archive.ts [${EDITION_KEYS.join("|")}]`)
    process.exit(2)
}

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported.
let failures = 0
for (const language of requested ? [requested] : EDITION_KEYS) {
    try {
        failures += await archive(language)
    } catch (error) {
        failures++
        console.error(`sgg.gov.ma ${language}: ${(error as Error).message}`)
    }
}
await db.$disconnect()
process.exit(failures ? 1 : 0)
