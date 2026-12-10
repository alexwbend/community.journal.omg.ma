// Source: the regulatory documents www.oc.gov.ma's /fr/reglementations listing presents as
// PDF files (circulaires, instructions, lois et dahirs, décrets, arrêtés et décisions),
// reconciled with the stored rows (shared/regulators: new ones created, changed entries
// flagged). Running it twice is harmless. The `oc.gov.ma` DAG (pipeline/dags/oc.gov.ma.yaml)
// runs it daily, then archives the PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/oc.gov.ma/index.ts
import { decod, done, fetchBody, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTING, PORTAL, SITE } from "./portal"

// One page of the Drupal view: each entry is a `div.regle-box` carrying its category badge
// (`div.category`), its title (`h2`) and its files. A file is either an anchor to the PDF
// (Télécharger and Visualiser link the same file) or a row of the entry's popup (`li`), each
// with the version's own label (the French and Arabic versions of one instrument). The id is
// the file's path, so a file linked twice is one document; a popup row's label, fuller than
// the truncated h2, is the version's title.
function parse(html: string): Listed[] {
    const listed: Listed[] = []
    for (const segment of html.split(/(?=<div class="regle-box">)/).slice(1)) {
        const section = stripLine(segment.match(/class="category[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? "") || undefined
        const title = stripLine(segment.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? "")
        const files: { label: string; href: string }[] = []
        for (const row of segment.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
            const href = row[1]!.match(/href="([^"]+\.pdf[^"]*)"/)?.[1]
            if (href) files.push({ label: stripLine(row[1]!.match(/<span[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? ""), href })
        }
        if (files.length === 0) {
            for (const anchor of segment.matchAll(/<a\s[^>]*href="([^"]+\.pdf[^"]*)"/g)) files.push({ label: "", href: anchor[1]! })
        }
        const seen = new Set<string>()
        for (const file of files) {
            const url = new URL(file.href, SITE)
            if (seen.has(url.pathname)) continue
            seen.add(url.pathname)
            listed.push({ id: decod(url.pathname), title: file.label || title, section, url: url.toString() })
        }
    }
    return listed
}

// The listing's pages: page 0 first (its pager names the last one), then the rest.
async function walk(): Promise<Listed[]> {
    const url = new URL(LISTING, SITE)
    const first = await fetchBody(url.toString())
    const pages = [...first.matchAll(/(?:\?|&(?:amp;)?)page=(\d+)/g)].map((match) => Number(match[1]))
    const lastPage = pages.length ? Math.max(...pages) : 0

    const listed = parse(first)
    for (let page = 1; page <= lastPage; page++) {
        const pageUrl = new URL(url)
        pageUrl.searchParams.set("page", String(page))
        const rows = parse(await fetchBody(pageUrl.toString()))
        listed.push(...rows)
        console.log(`regulators ${PORTAL}: page ${page} read (${rows.length} documents)`)
    }
    console.log(`regulators ${PORTAL}: ${listed.length} documents, ${lastPage + 1} page(s)`)
    return listed
}

await done(PORTAL, async () => {
    await reconcile(PORTAL, await walk())
    return 0
})
