// Archives the PDF of every stored procurement document that is not in R2 yet: downloads it from
// marchespublics.gov.ma and saves it under `marchespublics/<name>.pdf` (documents.ts), keys of this
// module's own. Runs after the listing pass, in the `marchespublics.gov.ma` DAG. Running it twice
// is harmless: stored PDFs are skipped, and versions that share a file share the key — archiving the
// first archives them all.
//
// As with the sgg.gov.ma archive pass, no archive state is kept: each run asks R2 about every
// document, and PDFs the portal no longer serves are retried daily.
//
//   bun run sources/marchespublics.gov.ma/archive.ts
import db from "../../services/database"
import { exists, save } from "../../services/storage"
import { key } from "./documents"

const CONCURRENCY = Number(process.env.MARCHESPUBLICS_ARCHIVE_CONCURRENCY ?? 2)

// The file is not on marchespublics.gov.ma: a 404, or an HTML page served with a 200. The portal
// serves one such dead link today (the décret's French version, held by name on the page).
class Missing extends Error {}

// The portal's security layer can refuse a passage (403) or drop one transiently: retry those with
// a growing pause. A missing file is not retried — the portal lists nothing behind it.
async function download(source: string, attempts = 3): Promise<Uint8Array> {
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
            await Bun.sleep(attempt * 20_000)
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

async function archive(): Promise<number> {
    const documents = await db.procurementDocument.findMany({
        select: { name: true, url: true },
        orderBy: [{ section: "asc" }, { position: "asc" }],
    })
    let uploaded = 0
    const missing: string[] = []
    const failed: string[] = []

    await pool(documents, CONCURRENCY, async (document) => {
        const target = key(document.name)
        try {
            if (await exists(target)) return
            await save(target, await download(document.url))
            uploaded++
            console.log(`marchespublics.gov.ma: archived ${target}`)
        } catch (error) {
            if (error instanceof Missing) missing.push(document.name)
            else {
                failed.push(document.name)
                console.error(`marchespublics.gov.ma: ${target}: ${(error as Error).message}`)
            }
        }
    })

    console.log(
        `marchespublics.gov.ma: ${uploaded} archived, ${missing.length} missing on marchespublics.gov.ma, ` +
            `${failed.length} failed, ${documents.length} documents`,
    )
    if (missing.length) console.log(`marchespublics.gov.ma: missing ${missing.join(", ")}`)
    return failed.length
}

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported.
let failures = 0
try {
    failures = await archive()
} catch (error) {
    failures = 1
    console.error(`marchespublics.gov.ma: ${(error as Error).message}`)
}
await db.$disconnect()
process.exit(failures ? 1 : 0)
