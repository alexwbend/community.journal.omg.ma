// Source: the Bulletin officiel des annonces légales, judiciaires et administratives (BOAL), as
// annonces.gov.ma's public listing presents it: one PDF per issue, with the issue's number and
// publication date (portal.ts records the reachability and the BOACF gap). The pass walks the
// listing's pages once and reconciles the result with the stored rows (shared/regulators: new
// ones created, changed entries flagged). Running it twice is harmless. The `annonces.gov.ma`
// DAG (pipeline/dags/annonces.gov.ma.yaml) runs it nightly, then archives the PDFs (archive.ts)
// and reads their text (texts.ts).
//
//   bun run sources/annonces.gov.ma/index.ts
import { decod, done, fetchBody, reconcile, type Listed } from "../shared/regulators"
import { LISTING, PORTAL, SITE } from "./portal"

// The listing's date: dd/mm/yyyy, the day the issue came out.
function dateOf(day: string, month: string, year: string): Date {
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
}

// One page of the table: each row is <td class="fw-bold">5953</td><td>02/12/2026</td> and one
// anchor to the issue's PDF at /bulletins-officiels/<file>.pdf. The pager's rel="next" says
// another page follows (the last page has none).
function parse(html: string): { rows: Listed[]; next?: string } {
    const rows: Listed[] = []
    for (const row of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
        const segment = row[1]!
        const number = segment.match(/<td class="fw-bold">\s*([^<]+?)\s*<\/td>/)?.[1]?.trim()
        const date = segment.match(/<td>\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/td>/)
        const path = segment.match(/href="([^"]+\.pdf)"/)?.[1]
        if (!number || !date || !path) continue
        const url = new URL(path, SITE)
        rows.push({
            id: decod(url.pathname),
            title: `BOAL n° ${number}`,
            section: "boal",
            date: dateOf(date[1]!, date[2]!, date[3]!),
            url: url.toString(),
        })
    }
    return { rows, next: html.match(/<a[^>]+href="([^"]+)"[^>]*rel="next"/)?.[1] }
}

// The whole listing: page 1 first, then every page the pager names, with a cap so a pager that
// never stops cannot loop the run.
async function walk(): Promise<Listed[]> {
    const listed: Listed[] = []
    let url = new URL(LISTING, SITE).toString()
    for (let page = 1; ; page++) {
        const { rows, next } = parse(await fetchBody(url))
        listed.push(...rows)
        console.log(`regulators ${PORTAL}: page ${page} read (${rows.length} bulletins)`)
        if (!next) break
        if (page === 200) throw new Error(`more than 200 pages; is the pager stuck?`)
        url = new URL(next, SITE).toString()
    }
    return listed
}

await done(PORTAL, async () => {
    await reconcile(PORTAL, await walk())
    return 0
})
