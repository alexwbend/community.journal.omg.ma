// Source: the urban-planning documents (plans d'aménagement first) that www.autt.ma's
// "Documents d'urbanisme homologués" table lists as PDF files (portal.ts records the
// reachability of this vantage and what the table carries). The pass reads the table once: each
// row is a document (commune, centre, type, Date BO) and each PDF link in it a file, titled
// after the column that carries it. The result is reconciled with the stored rows
// (shared/regulators: new ones created, changed entries flagged). Running it twice is harmless.
// The `autt.ma` DAG (pipeline/dags/autt.ma.yaml) runs it nightly, then archives the PDFs
// (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/autt.ma/index.ts
import { decod, done, fetchBody, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTING, PORTAL, SITE } from "./portal"

// The labels of the columns that name their files themselves. The last column prints its
// anchor's own text instead ("Note de présentation", ...).
const COLUMNS = ["Décision d'homologation", "Plan graphique", "Réglement"]

// The row's Date BO, "14/07/2014", as a UTC date (the day the Bulletin officiel published the
// homologation, which is also the date the linked decision carries).
function dateOf(value: string): Date | undefined {
    const match = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    if (!match) return undefined
    return new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
}

// The table as the page prints it: one <tr> per document under <tbody>, seven <td> per row
// (Commune, Centre, Type document, Date BO, Plan graphique, Réglement, Autres documents), each
// file a plain anchor to /DocumentsAUT/... .pdf.
function parse(html: string): Listed[] {
    const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]
    if (body === undefined) throw new Error(`${LISTING}: no table in the page; has the listing changed?`)
    const listed: Listed[] = []
    for (const row of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
        const cells = [...row[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1]!)
        if (cells.length < 7) {
            console.warn(`regulators ${PORTAL}: a row with ${cells.length} cells; skipped`)
            continue
        }
        const commune = stripLine(cells[0]!)
        const centre = stripLine(cells[1]!)
        const type = stripLine(cells[2]!)
        const date = dateOf(stripLine(cells[3]!))
        const place = commune === centre ? commune : `${centre} / ${commune}`
        for (let column = 3; column < 7; column++) {
            const anchors = /<a\s[^>]*href=["']([^"']+?\.pdf[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi
            for (const anchor of cells[column]!.matchAll(anchors)) {
                const path = anchor[1]!
                const label = COLUMNS[column - 3] ?? stripLine(anchor[2]!)
                listed.push({
                    id: decod(path),
                    title: `${place} – ${label} (${type})`,
                    section: type.toLowerCase(),
                    date,
                    url: new URL(path, SITE).toString(),
                })
            }
        }
    }
    return listed
}

await done(PORTAL, async () => {
    const listed = parse(await fetchBody(new URL(LISTING, SITE).toString()))
    console.log(`regulators ${PORTAL}: ${listed.length} files listed on ${LISTING}`)
    await reconcile(PORTAL, listed)
    return 0
})
