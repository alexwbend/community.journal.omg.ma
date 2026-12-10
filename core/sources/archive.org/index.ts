// Source: historical Moroccan gazettes in the Internet Archive (archive.org), when it lists any.
// The evaluation that decided this shape is in portal.ts: the older Bulletin officiel archive is
// already acquired from sgg.gov.ma, and the other historical hosts are blocked or login-walled
// from this vantage, so archive.org is the one open listing this pass can walk.
//
// The pass searches archive.org for historical gazette items (portal.ts QUERY), reads each item's
// metadata, and takes every PDF it holds as one document. While the search lists nothing it logs
// the deferral and exits 0: the workflow is runnable every night and does nothing. If an item ever
// appears it is reconciled with the stored RegulatorDocument rows (shared/regulators: new ones
// created, changed entries flagged); running it twice is harmless. The `archive.org` DAG
// (pipeline/dags/archive.org.yaml) runs it nightly, then archives the PDFs (archive.ts) and reads
// their text (texts.ts).
//
//   bun run sources/archive.org/index.ts
import { decod, done, fetchBody, reconcile, type Listed } from "../shared/regulators"
import { PORTAL, QUERY, ROWS, SEARCH, SITE } from "./portal"

// One item of archive.org's search response.
interface Item {
    identifier: string
    title?: string
    date?: string
}

interface Search {
    response: { numFound: number; start: number; docs: Item[] }
}

// The metadata of one item, as /metadata/<identifier> serves it.
interface Metadata {
    metadata?: { title?: string; date?: string }
    files?: { name: string }[]
}

// One page of the search, as archive.org's Solr endpoint answers it.
async function page(number: number): Promise<Search> {
    const url = new URL(SEARCH)
    url.searchParams.set("q", QUERY)
    for (const field of ["identifier", "title", "date"]) url.searchParams.append("fl[]", field)
    url.searchParams.set("rows", String(ROWS))
    url.searchParams.set("page", String(number))
    url.searchParams.set("output", "json")
    return JSON.parse(await fetchBody(url.toString())) as Search
}

// The items of the whole result set.
async function search(): Promise<Item[]> {
    const items: Item[] = []
    for (let number = 1; ; number++) {
        const { response } = await page(number)
        items.push(...response.docs)
        console.log(`archive.org: search page ${number}: ${response.docs.length} of ${response.numFound} item(s)`)
        if (response.docs.length === 0 || items.length >= response.numFound) return items
    }
}

// A full YYYY-MM-DD date only: a bare year would invent the day.
function date(value: string | undefined): Date | undefined {
    const match = value?.match(/^\d{4}-\d{2}-\d{2}/)
    return match ? new Date(`${match[0]}T00:00:00Z`) : undefined
}

// The documents of one item: every PDF it holds (a gazette item is usually one file, a bound
// volume may split into several).
async function documents(item: Item): Promise<Listed[]> {
    const meta = JSON.parse(await fetchBody(`${SITE}/metadata/${encodeURIComponent(item.identifier)}`)) as Metadata
    const title = meta.metadata?.title ?? item.title ?? item.identifier
    const day = date(meta.metadata?.date ?? item.date)
    const pdfs = (meta.files ?? []).map((file) => file.name).filter((name) => name.toLowerCase().endsWith(".pdf"))
    return pdfs.map((name) => ({
        id: decod(`${item.identifier}/${name}`),
        title: pdfs.length > 1 ? `${title} — ${name}` : title,
        section: "archive.org",
        date: day,
        url: `${SITE}/download/${encodeURIComponent(item.identifier)}/${name.split("/").map(encodeURIComponent).join("/")}`,
    }))
}

const items = await search().catch((error: Error): Item[] => {
    // The one open host this pass reads is not answering: that is the deferral, not a failed run
    // (portal.ts records the other hosts' blockers). The message keeps the exact reason in the log.
    console.log(`archive.org: deferred: the search endpoint is not readable: ${error.message}`)
    process.exit(0)
})

const listed: Listed[] = []
for (const item of items) listed.push(...(await documents(item)))

if (listed.length === 0) {
    console.log("archive.org: deferred: no historical Moroccan gazette item is listed; nothing to reconcile")
    process.exit(0)
}

await done(PORTAL, async () => {
    await reconcile(PORTAL, listed)
    return 0
})
