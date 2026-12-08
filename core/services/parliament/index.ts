// The parliamentary corpus behind the three sources (sources/chambredesrepresentants.ma,
// sources/chambredesconseillers.ma, sources/parlement.ma): works of the legislative process and
// their documents, reconciled from the sites' listings — the FRBR works of a text and their
// versions, not gazette issues (`Issue` stays the Bulletin officiel's own). Shared by the three
// modules, which each walk their site in the shape sgg.gov.ma taught: a listing pass
// (sources/<site>/index.ts) that reconciles what the site lists, an archive pass
// (sources/<site>/archive.ts) that keeps every document's file in R2, a Cursor row per site so
// an interrupted pass resumes where it stopped, and R2 keys of their own (`parliament/…` —
// never the gazette's `ar|fr/…` layout).
import { createHash } from "node:crypto"
import db from "../database"
import { documentKindOf, extensionOf, type WorkKind } from "./parse"

export * from "./parse"

// A work as a site's listing presents it. `number` is its own number for the text when the
// title carries one ("60.26"), the work page's path otherwise; the module walking the listings
// decides. `hash` covers every entry field, so an unchanged entry costs one update.
export interface ListedWork {
    number: string
    kind: WorkKind
    title: string
    url: string
    state: string | null
    session: string | null
    approvedAt: Date | null
}

// A document of a work's process, as its site publishes it. Same label, reading and URL — the
// same document whatever the listing repeated it in; the hash covers exactly those three, and a
// changed label or URL is a new version of the work, not an edit of the stored one. `position`
// is a site that numbers its documents itself asking for its number (parlement.ma's debates
// issues); everything else appends.
export interface Document {
    reading: number | null
    label: string | null
    url: string
    date: Date | null
    position?: number | null
}

export function hashOf(fields: unknown[]): string {
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

export function workHash(work: { kind: string; title: string; url: string; state: string | null; session: string | null; approvedAt: Date | null }): string {
    return hashOf([work.kind, work.title, work.url, work.state, work.session, work.approvedAt ? work.approvedAt.toISOString() : null])
}

export function documentHash(document: { reading: number | null; label: string | null; url: string }): string {
    return hashOf([document.reading, document.label, document.url])
}

// The R2 key of a document's file: `parliament/<site>/<work>/<position>.<ext>`. This layout is
// the parliament sources' own — the gazette's `ar/7559.pdf` layout belongs to sgg.gov.ma alone.
export function keyOf(source: string, number: string, position: number, url: string): string {
    return `parliament/${source}/${number}/${position}.${extensionOf(url)}`
}

// Fetches a page as text, retrying a few times: the parliament sites, like most government
// sites, time out on a burst or yawn between requests. Distinguishes a page that answers (ok)
// from anything else (throw, with status).
export async function fetchText(url: string, attempts = 3, site: string = new URL(url).host): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                headers: {
                    accept: "text/html,application/xhtml+xml,*/*;q=0.8",
                    "accept-language": "ar,fr;q=0.9,en;q=0.8",
                },
                redirect: "follow",
                signal: AbortSignal.timeout(90_000),
            })
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            return response.text()
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`${site}: ${url} failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

// Resolves a listing's href against the site's — the chambers publish some absolute and some
// relative, and documents under /sites/default/files.
export function absolute(href: string, site: string): string {
    return new URL(href, site).toString()
}

// How far a source's listing pass has got (the Cursor model, one row per site): the position is
// the module's own encoding of where its walk stands — 0 means the last pass completed, so the
// next one starts from the top; the module writes its own encoding after every unit it stores.
export async function cursorOf(source: string): Promise<bigint> {
    return (await db.cursor.findUnique({ where: { source } }))?.position ?? 0n
}

export async function moveTo(source: string, position: bigint): Promise<void> {
    await db.cursor.upsert({ where: { source }, create: { source, position }, update: { position } })
}

// Reconciles one unit of a site's listing — for chambredesrepresentants.ma a page of its
// listings (works plus their own pages' documents), for chambredesconseillers.ma and
// parlement.ma a page of their tables — into the stored works and documents. The unit is
// committed whole: its works that changed update in place (the fields move with the text they
// describe — a state's evolution is the data, not a review case), its documents only ever
// append (a changed label or URL is a new version; nothing lists false documents), and
// everything the site no longer lists is left as is, its `seenAt` behind the pass.
export interface Reconciled {
    works: { created: number; updated: number; seen: number }
    documents: { created: number; seen: number }
}

// A work as the pass proposes to store it, with the documents its listing or its page carries.
export interface WorkWithDocuments {
    work: ListedWork
    documents: Document[]
}


export async function reconcile(source: string, unit: WorkWithDocuments[]): Promise<Reconciled> {
    const now = new Date()
    const numbers = [...new Set(unit.map((entry) => entry.work.number))]
    const storedWorks = await db.work.findMany({ where: { source, number: { in: numbers } }, select: { number: true, url: true, hash: true } })
    const stored = new Map(storedWorks.map((work) => [work.number, work]))
    const storedDocuments = await db.version.findMany({
        where: { source, number: { in: numbers } },
        select: { number: true, position: true, hash: true },
    })
    const storedOf = new Map<string, { position: number; hash: string }[]>()
    for (const version of storedDocuments) {
        const of = storedOf.get(version.number) ?? []
        of.push({ position: version.position, hash: version.hash })
        storedOf.set(version.number, of)
    }

    // A listing repeats a work — the same text twice on one page of the archive, one work two
    // listings carry — and the repeated entry holds the same page's documents: one work, one
    // set of documents, the first entry's fields. Merged before anything is written, so a
    // listing's repetition never allocates its documents twice.
    const ofNumber = new Map<string, WorkWithDocuments[]>()
    for (const entry of unit) {
        const of = ofNumber.get(entry.work.number) ?? []
        of.push(entry)
        ofNumber.set(entry.work.number, of)
    }
    unit = [...ofNumber.values()].map((repeated) => {
        const first: WorkWithDocuments = repeated[0]!
        for (const other of repeated.slice(1)) {
            first.documents.push(
                ...other.documents.filter((document) => !first.documents.some((old) => old.reading === document.reading && old.label === document.label && old.url === document.url)),
            )
        }
        return first
    })

    const createdWorks: (ListedWork & { source: string; hash: string; seenAt: Date })[] = []
    const updatedWorks: (ListedWork & { source: string; hash: string; seenAt: Date })[] = []
    const seenWorks: string[] = []
    const createdDocuments: { source: string; number: string; position: number; kind: string | null; reading: number | null; label: string | null; date: Date | null; url: string; hash: string; seenAt: Date }[] = []
    const seenDocuments: { number: string; hash: string }[] = []
    // The work numbers this pass had to disambiguate, for the summary log.
    const renamed: string[] = []

    for (const { work, documents } of unit) {
        let entry = work
        const existing = stored.get(entry.number)
        if (existing && existing.url !== entry.url) {
            // The same number names a different page: two texts of two legislatures, most
            // likely. The newest keeps its number only when no one held it first; otherwise the
            // page's own path tells them apart.
            renamed.push(entry.number)
            entry = { ...work, number: `${entry.number}-${slugOf(work.url)}` }
        }
        const hash = workHash(entry)
        if (!stored.has(entry.number)) {
            stored.set(entry.number, { number: entry.number, url: entry.url, hash })
            createdWorks.push({ source, ...entry, hash, seenAt: now })
        } else if (stored.get(entry.number)!.hash !== hash) {
            updatedWorks.push({ source, ...entry, hash, seenAt: now })
        } else seenWorks.push(entry.number)

        const already = new Map((storedOf.get(entry.number) ?? []).map((version) => [version.hash, version.position]))
        let next = (storedOf.get(entry.number) ?? []).reduce((max, version) => Math.max(max, version.position), 0)
        const taken = new Set((storedOf.get(entry.number) ?? []).map((version) => version.position))
        const seenHashes = new Set<string>()
        for (const document of documents) {
            const hash = documentHash(document)
            if (seenHashes.has(hash)) continue
            seenHashes.add(hash)
            const hinted = document.position ?? null
            if (already.has(hash)) {
                seenDocuments.push({ number: entry.number, hash })
                continue
            }
            // The site's own numbering when it gave one and no document holds it; the append
            // counter otherwise, never twice.
            let position = hinted !== null && !taken.has(hinted) ? hinted : ++next
            while (taken.has(position)) position = ++next
            taken.add(position)
            next = Math.max(next, position)
            createdDocuments.push({
                source,
                number: entry.number,
                position,
                kind: documentKindOf(document.label ?? ""),
                reading: document.reading,
                label: document.label,
                date: document.date,
                url: document.url,
                hash,
                seenAt: now,
            })
        }
    }

    // Everything the unit lists again is seen by this pass, whatever else changed in its row.
    const seenAgain = [...new Set([...updatedWorks.map((work) => work.number), ...seenWorks])]
    await db.$transaction([
        db.work.createMany({ data: createdWorks }),
        ...updatedWorks.map((work) => db.work.update({ where: { source_number: { source, number: work.number } }, data: work })),
        db.work.updateMany({ where: { source, number: { in: seenAgain } }, data: { seenAt: now } }),
        db.version.createMany({ data: createdDocuments }),
        ...seenDocuments.map((seen) => db.version.updateMany({ where: { source, number: seen.number, hash: seen.hash }, data: { seenAt: now } })),
    ])

    if (renamed.length) console.warn(`${source}: numbers listed twice with different pages, disambiguated: ${renamed.join(", ")}`)
    return {
        works: { created: createdWorks.length, updated: updatedWorks.length, seen: seenWorks.length },
        documents: { created: createdDocuments.length, seen: seenDocuments.length },
    }
}

// The last path segment of a work's page — the chambers' own path for a text, unique
// whatever its title numbers — used to tell two same-numbered texts apart.
function slugOf(url: string): string {
    const path = decodeURIComponent(new URL(url).pathname)
    const slug = path.split("/").filter(Boolean).pop() ?? url
    return slug.replace(/-/g, "").slice(0, 24)
}

// The archive pass of one site: every stored document whose file is not yet in R2, downloaded
// from the site and saved under its own key (keyOf). Runs after the listing pass, in each
// site's DAG. Running it twice is harmless: stored files are skipped. The file is not on the
// site (a 404, or an HTML page): reported as missing and retried the next run, like
// sgg.gov.ma's; anything else fails the pass so Dagu shows it.
export async function archive(source: string): Promise<number> {
    const { exists, save } = await import("../storage")
    const versions = await db.version.findMany({ where: { source }, select: { number: true, position: true, url: true }, orderBy: { createdAt: "asc" } })
    const CONCURRENCY = Number(process.env.PARLIAMENT_ARCHIVE_CONCURRENCY ?? 4)
    let archived = 0
    const missing: string[] = []
    let failed = 0

    let next = 0
    const worker = async () => {
        while (next < versions.length) {
            const version = versions[next++]!
            const key = keyOf(source, version.number, version.position, version.url)
            try {
                if (await exists(key)) continue
                const body = await download(version.url)
                await save(key, body, typeOf(version.url))
                archived++
                console.log(`${source}: archived ${key}`)
            } catch (error) {
                if (error instanceof Missing) missing.push(key)
                else {
                    failed++
                    console.error(`${source}: ${key}: ${(error as Error).message}`)
                }
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, versions.length) }, worker))

    console.log(`${source}: ${archived} archived, ${missing.length} missing on the site, ${failed} failed, ${versions.length} documents`)
    if (missing.length) console.log(`${source}: missing ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? " …" : ""}`)
    return failed
}

// The file is not on the site: a 404, or an HTML page served with a 200.
class Missing extends Error {}

async function download(url: string, attempts = 5): Promise<Uint8Array> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(5 * 60_000) })
            if (response.status === 404) throw new Missing(`${url}: 404`)
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            const body = new Uint8Array(await response.arrayBuffer())
            const head = Buffer.from(body.subarray(0, 256)).toString("latin1")
            if (head.includes("%PDF") || head.startsWith("PK") || head.includes("<?xml")) return body
            throw new Missing(`${url} is not a document (${response.headers.get("content-type")}, ${body.length} bytes)`)
        } catch (error) {
            if (error instanceof Missing || attempt >= attempts) throw error
            await Bun.sleep(attempt * 30_000)
        }
    }
}

// The content type the file is stored under, from its extension: everything the sites tap is a
// PDF, and this only marks what is not.
function typeOf(url: string): string {
    switch (extensionOf(url)) {
        case "doc":
            return "application/msword"
        case "docx":
            return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        case "zip":
            return "application/zip"
        case "txt":
            return "text/plain"
        default:
            return "application/pdf"
    }
}
