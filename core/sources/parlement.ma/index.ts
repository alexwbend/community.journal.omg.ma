// Source: the parliament's own record of its plenary sittings, as www.parlement.ma publishes
// them, in the pipeline's own shape (services/parliament): the listing pass walks the one page
// of the engine behind الجريدة الرسمية للبرلمان (البحث-الجريدة-الرسمية-للبرلمان) — the
// catalogue of the Chambers' debates issues (مداولات مجلس النواب, مداولات مجلس المستشارين),
// the Journal officiel du Parlement, a numbered instalment per sitting cycle. The engine lists
// the latest issues: each of them is one numbered instalment of one chamber's debates series —
// the travaux préparatoires of the legislative process, read at the plenary sittings where
// texts were debated and adopted — so the series is the work (FRBR: a continuing work, its
// issues its versions) and the work's number is the chamber. The pass reconciles the page; new
// issues appear at the top of the engine, and the pass drains them; older issues leave the
// engine's window and stay archived as they were. The archive pass (archive.ts) keeps every
// issue's file in R2. Running a pass twice is harmless: reconciled again, nothing moves.
//
//   bun run sources/parlement.ma/index.ts
import db from "../../services/database"
import {
    absolute,
    fetchText,
    isDocumentUrl,
    moveTo,
    parseIsoDate,
    reconcile,
    textOf,
    type Document,
    type ListedWork,
    type WorkWithDocuments,
} from "../../services/parliament"

const SITE = "https://www.parlement.ma"
const SOURCE = "parlement.ma"
// The engine's exposed filters name the chambers by value, its rows by their own words; the
// work's number is the chamber, as the domains of the houses themselves write it.
const LISTING = `${SITE}/ar/البحث-الجريدة-الرسمية-للبرلمان`
const CHAMBER: Record<string, string> = {
    "مداولات مجلس النواب": "representants",
    "مداولات مجلس المستشارين": "conseillers",
}

// The engine's table: one row per debates issue — its number, its publication date, its
// download, the chamber it records.
function parseRows(html: string): { number: string | null; date: Date | null; url: string | null; chamber: string | null; chamberLabel: string | null }[] {
    const rows: { number: string | null; date: Date | null; url: string | null; chamber: string | null; chamberLabel: string | null }[] = []
    for (const row of html.slice(html.indexOf("<table")).matchAll(/<tr>(.*?)<\/tr>/gs)) {
        const cells = [...row[1]!.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]/gs)].map((cell) => cell[1])
        if (cells.length < 4) continue
        const url = row[1]!.match(/<a href="([^"]+)"[^>]*>/)?.[1]
        const chamberLabel = textOf(cells[3]!)
        const chamber = Object.entries(CHAMBER).find(([name]) => chamberLabel === name)?.[1] ?? null
        rows.push({
            number: textOf(cells[0]!) || null,
            date: parseIsoDate(textOf(cells[1]!)),
            url: url ? absolute(url, SITE) : null,
            chamber,
            chamberLabel,
        })
    }
    return rows
}

let failed = false

// The pass's one page: the latest issues, each an instalment of its chamber's series — the
// number the engine prints is it (and the position of the version), the date the publication's.
const html = await fetchText(LISTING, 3, SOURCE).catch((error) => {
    failed = true
    console.error(`${SOURCE}: ${LISTING}: ${(error as Error).message}`)
    return null as string | null
})

if (html !== null) {
    const works = new Map<string, WorkWithDocuments>()
    for (const row of parseRows(html)) {
        if (!row.number || !row.url || !row.chamber) {
            if (row.number || row.url) console.warn(`${SOURCE}: row without number, chamber or download skipped`)
            continue
        }
        const issue = Number(row.number.match(/\d+/)?.[0] ?? Number.NaN)
        if (Number.isNaN(issue)) {
            console.warn(`${SOURCE}: issue "${row.number}" is not a number; skipped`)
            continue
        }
        if (!isDocumentUrl(new URL(row.url))) {
            console.warn(`${SOURCE}: row ${row.number} is not a document (${row.url}); skipped`)
            continue
        }
        // The issue is its own position: the engine numbers its instalments, and the number is
        // steady across its window (a re-listed issue re-enters at the same place every pass).
        const document: Document = { reading: null, label: row.number, url: row.url, date: row.date, position: issue }
        const work: ListedWork = {
            number: row.chamber,
            kind: "debates",
            title: row.chamberLabel ?? row.chamber,
            url: LISTING,
            state: null,
            session: null,
            approvedAt: null,
        }
        const entry = works.get(row.chamber) ?? { work, documents: [] }
        if (!works.has(row.chamber)) works.set(row.chamber, entry)
        if (!entry.documents.some((old) => old.label === document.label && old.url === document.url)) entry.documents.push(document)
    }

    try {
        const summary = await reconcile(SOURCE, [...works.values()])
        console.log(
            `${SOURCE}: ${summary.works.created} new series, ${summary.works.updated} changed, ${summary.works.seen} unchanged; ` +
                `${summary.documents.created} new issues, ${summary.documents.seen} unchanged`,
        )
        await moveTo(SOURCE, 1n) // the pass's single page committed; the next pass walks it again
    } catch (error) {
        failed = true
        console.error(`${SOURCE}: ${(error as Error).message}`)
    }
}

await db.$disconnect()
process.exit(failed ? 1 : 0)
