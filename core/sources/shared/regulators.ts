// The half every regulator-portal source module shares (bam.ma, ammc.ma, acaps.ma, anrt.ma —
// one module per portal under sources/). The semantics follow sources/sgg.gov.ma's two passes
// exactly, so the portals behave like the gazette source does:
//
//   listing pass   reads the portal's whole listing and reconciles it with the stored
//                  RegulatorDocument rows (in the same transaction):
//
//     new entry         created, with the hash of its listing entry
//     same hash         seen again: seenAt moves to this pass
//     different hash    flagged, never overwritten: `change` holds the portal's entry and
//                       `changedAt` when it was first seen, for the backoffice to review
//     not listed        left as is; its seenAt stays behind the portal's latest pass
//
//   archive pass    stores every listed document's file that is not in R2 yet, under
//                   `regulators/<portal>/…` (key() below): running it twice is harmless.
import { createHash } from "node:crypto"
import db from "../../services/database"
import { readText } from "../../services/pdf"
import { kindOf } from "../../services/regulators/classify"
import { exists, save } from "../../services/storage"

// What a portal's listing pass extracts of one document.
export interface Listed {
    id: string // the file's URL path within the portal, decoded; the sites list no numbers,
    // so the file's own address is the document's identity
    title: string
    section?: string // the listing section as the module names it (each portal spells its own)
    date?: Date // the date the listing carries, when it carries one
    url: string // the document's file, absolute
}

// The id of a listed file, from its URL path (the sites differ in how far they encode paths).
export function decod(path: string): string {
    try {
        return decodeURIComponent(path)
    } catch {
        return path
    }
}

// Text of one row's HTML, read the way the sites write it: tags and entities out, inner space
// collapsed. Each module's header documents the fingerprint its row regexes match.
export function stripLine(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/&nbsp;/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#039;|&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\s+/g, " ")
        .trim()
}

// The sites are slow and sometimes throttle bursts: retry a few times, with a growing pause,
// before giving up. A 404 is not retried: a page (or file) missing from the portal is an answer.
export async function fetchBody(url: string, attempts = 3): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                headers: {
                    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "accept-language": "fr,fr-FR;q=0.9,en;q=0.8",
                    "user-agent":
                        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
                    referer: `${new URL(url).origin}/`,
                },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (response.status === 404) throw new Missing(`${url}: 404`)
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            return await response.text()
        } catch (error) {
            if (error instanceof Missing || attempt >= attempts) throw error
            console.warn(`regulators: ${url} failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

// The file is not on the portal: a 404, or an HTML page served with a 200.
export class Missing extends Error {}

// Reconciles `listed` (a portal's whole listing; the module walks every page and category of
// the site into it first) with the stored rows of `portal`, with the semantics above. Running
// it twice from the same listing is harmless.
export async function reconcile(portal: string, listed: Listed[]): Promise<void> {
    // Postgres text cannot hold NUL: a portal's HTML occasionally carries one.
    const clean = (value: string | undefined): string | undefined => value?.replace(/\u0000/g, "")
    const entries = new Map<string, Listed>()
    for (const entry of listed) {
        if (entries.has(entry.id)) {
            console.warn(`regulators ${portal}: ${entry.id} is listed twice; keeping the first entry`)
            continue
        }
        entries.set(entry.id, { ...entry, title: clean(entry.title)!, section: clean(entry.section) })
    }

    const stored = await db.regulatorDocument.findMany({
        where: { portal },
        select: { id: true, hash: true, change: true },
    })
    const known = new Map(stored.map((document) => [document.id, document]))

    const now = new Date()
    const created: (Listed & { portal: string; hash: string; seenAt: Date })[] = []
    const seen: string[] = []
    const changed: { id: string; change: { hash: string; title: string; section?: string; date?: string; url: string } }[] = []

    for (const [id, entry] of entries) {
        const digest = hash(entry)
        const existing = known.get(id)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ portal, ...entry, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push(id)
        else changed.push({ id, change: { hash: digest, ...entry, date: entry.date?.toISOString() } })
    }

    await db.$transaction([
        db.regulatorDocument.createMany({ data: created }),
        db.regulatorDocument.updateMany({ where: { portal, id: { in: seen } }, data: { seenAt: now } }),
        ...changed.map(({ id, change }) =>
            db.regulatorDocument.update({
                where: { portal_id: { portal, id } },
                data: { seenAt: now, change, changedAt: now },
            }),
        ),
    ])

    const unlisted = stored.filter((document) => !entries.has(document.id)).length
    console.log(
        `regulators ${portal}: ${entries.size} listed, ${created.length} new, ${seen.length} unchanged, ` +
            `${changed.length} changed, ${unlisted} no longer listed`,
    )
}

function hash(entry: Listed): string {
    return createHash("sha256")
        .update(JSON.stringify([entry.id, entry.title, entry.section, entry.date?.toISOString(), entry.url]))
        .digest("hex")
}

// A document's file: downloaded from its portal, retried the way fetchBody is. A missing file
// is not retried, and neither is one that is not a PDF.
export async function download(url: string, attempts = 5): Promise<Uint8Array> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                headers: {
                    accept: "application/pdf,*/*;q=0.8",
                    "accept-language": "fr,fr-FR;q=0.9,en;q=0.8",
                    "user-agent":
                        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
                    referer: `${new URL(url).origin}/`,
                },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (response.status === 404) throw new Missing(`${url}: 404`)
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            const body = new Uint8Array(await response.arrayBuffer())
            if (!isPdf(body))
                throw new Missing(`${url} is not a PDF (${response.headers.get("content-type")}, ${body.length} bytes)`)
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
export async function pool<T>(items: T[], concurrency: number, task: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
        while (next < items.length) await task(items[next++]!)
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}

// The archive pass of one portal: every stored document whose file is not in R2 yet is
// downloaded from its portal and stored by `key` (the module's). Returns the number of
// downloads that failed for another reason than the file being missing, so the module can
// fail the run the way sources/sgg.gov.ma's pass does.
export async function archive(portal: string, key: (document: { id: string }) => string): Promise<number> {
    const documents = await db.regulatorDocument.findMany({
        where: { portal },
        select: { id: true, url: true },
        orderBy: { seenAt: "desc" },
    })
    let uploaded = 0
    const missing: string[] = []
    const failed: string[] = []

    await pool(documents, Number(process.env.REGULATOR_ARCHIVE_CONCURRENCY ?? 4), async (document) => {
        const target = key(document)
        try {
            if (await exists(target)) return
            await save(target, await download(document.url))
            uploaded++
            console.log(`regulators ${portal}: archived ${target}`)
        } catch (error) {
            if (error instanceof Missing) missing.push(document.id)
            else {
                failed.push(document.id)
                console.error(`regulators ${portal}: ${target}: ${(error as Error).message}`)
            }
        }
    })

    console.log(
        `regulators ${portal}: ${uploaded} archived, ${missing.length} missing on the portal, ` +
            `${failed.length} failed, ${documents.length} documents`,
    )
    if (missing.length) console.log(`regulators ${portal}: missing ${missing.join(", ")}`)
    return failed.length
}

// The text pass of one portal: every stored document whose text layer has not been read yet
// gets it (services/pdf reads the archived PDF in R2, ranges only), then its kind
// (services/regulators/classify). A file with no text layer (a scan) is stored as "" so it is
// not read again: OCR is not done here. A file not in R2 is left for the archive pass, which
// runs before this one in the DAG. Idempotent: a document with textAt set is skipped. Returns
// the number of documents that failed for another reason than the file being absent.
export async function texts(portal: string, key: (document: { id: string }) => string): Promise<number> {
    const documents = await db.regulatorDocument.findMany({
        where: { portal, textAt: null },
        select: { id: true, title: true, section: true },
        orderBy: { seenAt: "desc" },
    })
    let read = 0
    const missing: string[] = []
    const failed: string[] = []

    await pool(documents, Number(process.env.REGULATOR_TEXT_CONCURRENCY ?? 2), async (document) => {
        const target = key(document)
        try {
            if (!(await exists(target))) {
                missing.push(document.id)
                return
            }
            const reading = await readText(target)
            // Postgres text cannot hold NUL, and a PDF's text layer occasionally yields one.
            const text = reading.pages
                .map((page) => page.text.replace(/\u0000/g, ""))
                .filter(Boolean)
                .join("\n\n")
            await db.regulatorDocument.update({
                where: { portal_id: { portal, id: document.id } },
                data: { text, textChars: text.length, kind: kindOf({ title: document.title, section: document.section, text }), textAt: new Date() },
            })
            read++
            console.log(`regulators ${portal}: read ${document.id} (${reading.pages.length} pages, ${text.length} characters)`)
        } catch (error) {
            failed.push(document.id)
            console.error(`regulators ${portal}: ${document.id}: ${(error as Error).message}`)
        }
    })

    console.log(
        `regulators ${portal}: ${read} read, ${missing.length} not archived yet, ${failed.length} failed, ` +
            `${documents.length} documents`,
    )
    if (missing.length) console.log(`regulators ${portal}: not in R2: ${missing.join(", ")}`)
    return failed.length
}

// The end of a module's pass: `pass` returns the number of failures (or throws — a thrown
// error counts as one); the run exits on them, after the database is always disconnected.
export async function done(portal: string, pass: () => Promise<number>): Promise<void> {
    let failures = 1
    try {
        failures = await pass()
    } catch (error) {
        console.error(`regulators ${portal}: ${(error as Error).message}`)
    }
    await db.$disconnect()
    process.exit(failures ? 1 : 0)
}

// The R2 key of a regulator document, `regulators/<portal>/<slug>-<hash12>.pdf`: the portal's
// own prefix (never the gazette's `ar/` or `fr/`), the file's cleaned name, and the first 12
// hex of the sha256 of the document's id, so names alone can never collide. Deterministic, so
// the archive pass is idempotent; only the module per portal calls it.
export function key(portal: string, id: string): string {
    const slug = id
        .split("/")
        .filter(Boolean)
        .at(-1)!
        .replace(/\.pdf$/i, "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120)
    return `regulators/${portal}/${slug}-${createHash("sha256").update(id).digest("hex").slice(0, 12)}.pdf`
}
