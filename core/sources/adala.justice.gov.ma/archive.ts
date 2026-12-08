// Archives the PDF of every file adala.justice.gov.ma lists — one version of a text, one R2
// key (site.ts): `adala/uploads/2026/11/27/….pdf`, its own prefix, never the Bulletin's
// `ar/<number>.pdf` layout. Runs after the listing pass, in the adala DAG; running it again is
// harmless — stored files are skipped, and the portal's vanished files (a law re-uploaded
// deletes the file of the version before it, while the index may keep the path) are reported
// and retried each run, the way the sgg.gov.ma pass retries its missing PDFs. Both fountains'
// files pass through: the version rows the index named, and the feed's announcements — whose
// files can outlive the index's memory of them.
//
//   bun run sources/adala.justice.gov.ma/archive.ts
import db from "../../services/database"
import { exists, save } from "../../services/storage"
import { fileUrl, key } from "./site"

const CONCURRENCY = Number(process.env.ADALA_ARCHIVE_CONCURRENCY ?? 4)

// The file is not on the portal: a 404, or an HTML page served with a 200.
class Missing extends Error {}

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
            await Bun.sleep(attempt * 30_000)
        }
    }
}

function isPdf(body: Uint8Array): boolean {
    return body.length > 4 && Buffer.from(body.subarray(0, 1024)).includes("%PDF")
}

// Runs `task` over `items`, `concurrency` at a time (the sgg.gov.ma archive's worker pool).
async function pool<T>(items: T[], concurrency: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}

async function archive(): Promise<number> {
    const texts = await db.adalaText.findMany({ select: { path: true } })
    const releases = await db.adalaRelease.findMany({ select: { filePath: true } })
    const paths = new Set<string>([...texts.map((text) => text.path), ...releases.map((release) => release.filePath)].filter(Boolean))
    const targets = [...paths]

    let uploaded = 0
    const missing: string[] = []
    const failed: string[] = []

    await pool(targets, CONCURRENCY, async (path) => {
        const target = key(path)
        try {
            if (await exists(target)) return
            await save(target, await download(fileUrl(path)))
            uploaded++
            console.log(`adala.justice.gov.ma: archived ${target}`)
        } catch (error) {
            if (error instanceof Missing) missing.push(path)
            else {
                failed.push(path)
                console.error(`adala.justice.gov.ma: ${target}: ${(error as Error).message}`)
            }
        }
    })

    console.log(
        `adala.justice.gov.ma: ${uploaded} archived, ${missing.length} missing on the portal, ${failed.length} failed, ${targets.length} files`,
    )
    if (missing.length)
        console.log(
            `adala.justice.gov.ma: missing ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ` … (+${missing.length - 10} more)` : ""}`,
        )
    return failed.length
}

// The run fails when a download failed for another reason than the file being missing, so Dagu
// shows it; missing files are expected and only reported (the sgg.gov.ma archive's convention).
const failures = await archive()
await db.$disconnect()
process.exit(failures ? 1 : 0)
