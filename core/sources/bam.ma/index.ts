// Source: the regulatory documents Bank Al-Maghrib's pages list as files, at www.bkam.ma
// (portal.ts records why bam.ma's own domain cannot be read from this vantage and what route
// the module takes instead). The pass walks the PAGES once, reads every link to a file under
// /fr/content/download/ with the anchor's text as the document's title, and reconciles the
// result with the stored rows (shared/regulators: new ones created, changed entries flagged).
// Running it twice is harmless. The `bam.ma` DAG (pipeline/dags/regulators.yaml) runs it daily,
// then archives the PDFs (archive.ts).
//
//   bun run sources/bam.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { PAGES, PORTAL, SITE } from "./portal"

// One anchor of a bkam.ma page: a file the page lists, with the anchor's text as its title.
function parse(page: string, html: string): Listed[] {
    const listed: Listed[] = []
    const anchors =
        /<a\s[^>]*?href="(\/(?:fr\/)?content\/download\/[^"]+?\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi
    const section = page.replace(/^\/fr\//, "").toLowerCase()
    for (const anchor of html.matchAll(anchors)) {
        const path = anchor[1]!
        const title = stripLine(anchor[2]!)
        if (!title) console.warn(`regulators ${PORTAL}: ${path} has no name on ${page}; skipped`)
        else listed.push({ id: decod(path), title, section, url: new URL(path, SITE).toString() })
    }
    return listed
}

await done(PORTAL, async () => {
    // The four pages carry all of their regulatory documents in plain HTML: no pager, no
    // hidden listings (verified live — see probes in the run's PR body).
    const listed: Listed[] = []
    for (const page of PAGES) {
        listed.push(...parse(page, await fetchBody(new URL(page, SITE).toString())))
        console.log(`regulators ${PORTAL}: ${page} read`)
    }
    await reconcile(PORTAL, listed)
    return 0
})
