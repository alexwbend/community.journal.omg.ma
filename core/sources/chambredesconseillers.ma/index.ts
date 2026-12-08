// Source: the legislative works of مجلس المستشارين (the upper house) as
// www.chambredesconseillers.ma lists them, in the pipeline's own shape (services/parliament):
// the listing pass walks the house's النصوص page — quicktabs that its three views render in one
// HTML (a session's approved texts, the session after, and the quick search that reaches every
// approved text of the archive, 10 rows a page, ?page=N turning every view's page at once). Each
// row is one work whole: the text with its number (رقم 29.24), the date the house approved it
// (تاريخ الموافقة — the adoption record), and its study stages (مراحل الدراسة) — the prose of
// the process, whose links are the work's documents: the text as it was referred to the house,
// the committee report of each reading, the text as the house adopted it. Rows repeat across the
// views and pages; reconciliation meets each version once (services/parliament): a document
// lists again, or it is new. The archive pass (archive.ts) keeps every document in R2. Running
// a pass twice is harmless; the cursor (this source's Cursor row) is the page the pass stopped
// at, so a rerun resumes there.
//
//   bun run sources/chambredesconseillers.ma/index.ts [--page <n>]
//
// --page walks only that page of the listing: for a quick look, or to retry one page by hand.
import { createHash } from "node:crypto"
import db from "../../services/database"
import {
    absolute,
    cursorOf,
    fetchText,
    isDocumentUrl,
    moveTo,
    parseArabicDate,
    parseIsoDate,
    readingOf,
    reconcile,
    textOf,
    workKindOf,
    workNumberOf,
    type Document,
    type ListedWork,
    type WorkWithDocuments,
} from "../../services/parliament"

const SITE = "https://www.chambredesconseillers.ma"
const SOURCE = "chambredesconseillers.ma"
const LISTING = `${SITE}/ar/النصوص-0`
// The row the house cannot number ("مشروع قانون…" with no رقم) is stored under a hash of its
// title: deterministic, and one per text — the titles the house numbers cannot collide with
// them (the hash is hex, the numbers digits and dots).
const UNNUMBERED = (title: string) => `h/${createHash("sha256").update(title).digest("hex").slice(0, 12)}`

// The pages of a listing page's HTML. The quicktabs render every view at once (session views
// and the quick search), each with its own pager; the quick search is the deepest, so the
// widest pager names the walk's last page. FALLBACK: 200 pages seen in December 2026 — only
// when the page holds no pager at all (an unreadable view), so the pass still walks.
function lastPageOf(html: string): number {
    const pages = [...html.matchAll(/[?&]page=(\d+)/g)].map((match) => Number(match[1]))
    return pages.length > 0 ? Math.max(...pages) : 200
}

// The rows of a page: every quicktab view's table, each row a work whole. The same work may
// list in more than one view (a session's approved texts and the quick search both carry it):
// one entry per work, with its documents merged and its approval date the evident one.
function parseRows(html: string): WorkWithDocuments[] {
    const entries = new Map<string, WorkWithDocuments>()
    const body = html.slice(html.indexOf("quicktabs-container") > 0 ? html.indexOf("quicktabs-container") : 0)
    for (const row of body.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)) {
        const cells = [...row[1]!.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((cell) => cell[1])
        if (cells.length < 3) continue
        const title = textOf(cells[0]!)
        const approvedAt = parseIsoDate(textOf(cells[1]!)) ?? parseArabicDate(textOf(cells[1]!))
        const number = workNumberOf(title) ?? UNNUMBERED(title)
        const work: ListedWork = {
            number,
            kind: workKindOf(title) ?? "bill",
            title,
            // The house has no page per text: the listing's own row is the work, and its URL is
            // the listing that presents it.
            url: LISTING,
            state: null,
            session: null,
            approvedAt,
        }
        let entry = entries.get(number)
        if (!entry) entries.set(number, (entry = { work, documents: [] }))
        else if (entry.work.approvedAt === null && approvedAt !== null) entry.work = work

        const documents = parseStages(cells[2]!)
        for (const document of documents) {
            if (!entry.documents.some((old) => old.reading === document.reading && old.label === document.label && old.url === document.url)) {
                entry.documents.push(document)
            }
        }
    }
    return [...entries.values()]
}

// The documents of a work, read from its study stages: the field is the prose of the process,
// its paragraphs narrating it reading by reading (القراءة الأولى, القراءة الثانية), and the
// links in the prose are the documents the narration names (the text as it was referred to the
// house, the committee report, the text as adopted). The prose dates its acts as it goes; a
// document carries the last date before it, its own narration's (the pages date the acts, not
// the files). Anything the field links that is not a document (a committee, a member) the URL
// itself tells apart.
function parseStages(html: string): Document[] {
    const documents: Document[] = []
    let reading: number | null = null
    let date: Date | null = null
    // Reading headers, dates in prose, and links, each recognized where it stands.
    for (const match of html.matchAll(/القراءة\s*ال[أا]ولى|القراءة\s*الثانية|القراءة\s*الثالثة|<a href="([^"]+)"[^>]*>(.*?)<\/a>/gs)) {
        const [, href, label] = match
        if (!href) {
            // The narration moved to another reading: its acts come after the header, so the
            // dates carried over belong to the one before.
            reading = readingOf(textOf(match[0]))
            date = null
            continue
        }
        const url = new URL(href, SITE)
        const clean = textOf(label!)
        const found = parseArabicDate(textOf(match.input!.slice(Math.max(0, match.index - 200), match.index))) ?? parseIsoDate(textOf(match.input!.slice(Math.max(0, match.index - 200), match.index)))
        if (found) date = found
        if (!clean || !isDocumentUrl(url)) continue
        documents.push({ reading, label: clean, url: url.toString(), date })
    }
    return documents
}

const requested = process.argv.includes("--page") ? Number(process.argv[process.argv.indexOf("--page") + 1]) : null
let failed = false
const cursor = await cursorOf(SOURCE) // the page after the last committed one; 0 starts from the top

const first = await fetchText(`${LISTING}?page=0`, 3, SOURCE).catch((error) => {
    failed = true
    console.error(`${SOURCE}: page 0: ${(error as Error).message}`)
    return null
})
if (first !== null) {
    const last = requested ?? lastPageOf(first)
    for (let page = requested === null ? Number(cursor) : requested; page <= last; page++) {
        try {
            const html = page === 0 ? first : await fetchText(`${LISTING}?page=${page}`, 3, SOURCE)
            const entries = parseRows(html)
            const summary = await reconcile(SOURCE, entries)
            console.log(
                `${SOURCE} page ${page}: ${entries.length} works — ` +
                    `${summary.works.created} new, ${summary.works.updated} changed, ${summary.works.seen} unchanged; ` +
                    `${summary.documents.created} new documents, ${summary.documents.seen} unchanged`,
            )
            if (requested === null) await moveTo(SOURCE, BigInt(page + 1))
        } catch (error) {
            failed = true
            console.error(`${SOURCE}: page ${page}: ${(error as Error).message}`)
            break
        }
    }
    // The pass completed the listing: the next pass starts from the top; otherwise the cursor
    // keeps the page it stopped at for the rerun.
    if (!failed && requested === null) await moveTo(SOURCE, 0n)
}

await db.$disconnect()
process.exit(failed ? 1 : 0)
