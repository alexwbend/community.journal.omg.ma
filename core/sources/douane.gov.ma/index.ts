// Source: the circulars www.douane.gov.ma publishes (the ADII's customs doctrine: tariff
// classifications, procedures, instructions), reconciled with the stored rows when the portal
// can be read (shared/regulators: new ones created, changed entries flagged). portal.ts records
// the probe history: from this vantage the site's F5 BIG-IP front rejects every page request
// (the document files themselves download), so the pass is a deferring one: it probes, logs the
// blocker and exits 0 ("deferred"), and only a listing that comes through is reconciled. Running it twice is harmless. The `douane.gov.ma`
// DAG (pipeline/dags/douane.gov.ma.yaml) runs it daily, then archives the PDFs (archive.ts) and
// reads their text (texts.ts).
//
//   bun run sources/douane.gov.ma/index.ts
import { decod, done, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE } from "./portal"

// The probe waits this long for an answer: the front drops browser-like requests without one,
// so a run must not hang on it.
const TIMEOUT = Number(process.env.DOUANE_PROBE_TIMEOUT_MS ?? 60_000)

// One listing page read, or why it could not be.
type Probe = { page: string } | { blocked: string } | { failed: string }

// The pages declare UTF-8 but are written in windows-1252 ("Numéro" arrives as 0xe9 in the
// archived copy): decode strictly as UTF-8, and fall back when the bytes are not.
function decode(bytes: Uint8Array): string {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    } catch {
        return new TextDecoder("windows-1252").decode(bytes)
    }
}

// One GET. `blocked` is the portal refusing this vantage: the F5 "Request Rejected" page
// (served with HTTP 200) or no answer at all.
async function probe(url: string): Promise<Probe> {
    try {
        const response = await fetch(url, {
            headers: {
                accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "accept-language": "fr,fr-FR;q=0.9,en;q=0.8",
                "user-agent":
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
                referer: `${SITE}/`,
            },
            signal: AbortSignal.timeout(TIMEOUT),
        })
        if (!response.ok) return { failed: `${url}: ${response.status}` }
        const page = decode(new Uint8Array(await response.arrayBuffer()))
        if (page.includes("Request Rejected")) {
            const support = page.match(/support ID is:\s*(?:&lt;|<)([^&<>]+)/)?.[1]
            return { blocked: `F5 BIG-IP "Request Rejected"${support ? ` (support ID ${support})` : ""}` }
        }
        return { page }
    } catch (error) {
        return { blocked: `no answer (${(error as Error).message})` }
    }
}

// The date a row writes as dd/mm/yyyy, as UTC midnight.
function dateOf(value: string): Date | undefined {
    const match = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    if (!match) return undefined
    return new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
}

// One page of circulars (the row shape is portal.ts's): each block opens on its number's span
// and carries the number, the date, the "Objet :" paragraph and the document's
// /dms/loadDocument link. The pager's further pages are the page's POST form, so a GET pass
// reads what this page shows.
function parse(section: string, html: string): Listed[] {
    const listed: Listed[] = []
    for (const block of html.split(/(?=<span class="titreCirculaireValue">)/).slice(1)) {
        const number = stripLine(block.match(/<span class="titreCirculaireValue">([\s\S]*?)<\/span>/)?.[1] ?? "")
        const dateText = stripLine(block.match(/<span class="DateCirculaireValue">([\s\S]*?)<\/span>/)?.[1] ?? "")
        const objet = stripLine(
            block.match(/<span class="circulaireH3">\s*Objet\s*:<\/span>[\s\S]*?<p>([\s\S]*?)<\/p>/i)?.[1] ?? "",
        )
        const href = block.match(/href="([^"]*\/dms\/loadDocument\?[^"]*)"/)?.[1]
        if (!href) {
            console.warn(`regulators ${PORTAL}: a ${section} row without a document; skipped`)
            continue
        }
        // The attribute is HTML-escaped ("&amp;"), the address it names is not.
        const path = href.slice(href.indexOf("/dms/loadDocument")).replace(/&amp;/g, "&")
        const url = new URL(path, SITE)
        listed.push({
            id: decod(url.pathname + url.search),
            title: [number ? `Circulaire n° ${number}` : "Circulaire", dateText && `du ${dateText}`, objet && `: ${objet}`]
                .filter(Boolean)
                .join(" "),
            section,
            date: dateOf(dateText),
            url: url.toString(),
        })
    }
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    let read = 0
    let failures = 0
    for (const listing of LISTINGS) {
        const url = new URL(listing.path, SITE)
        for (const [name, value] of Object.entries(listing.query ?? {})) url.searchParams.set(name, value)
        const result = await probe(url.toString())
        if ("blocked" in result) {
            console.log(`regulators ${PORTAL}: ${result.blocked} at ${url}; deferred`)
            return 0
        }
        if ("failed" in result) {
            failures++
            console.error(`regulators ${PORTAL}: ${result.failed}`)
            continue
        }
        const rows = parse(listing.section, result.page)
        listed.push(...rows)
        read++
        console.log(`regulators ${PORTAL}: ${listing.section} read (${rows.length} documents)`)
    }
    if (read) await reconcile(PORTAL, listed)
    else console.log(`regulators ${PORTAL}: nothing read; deferred`)
    return failures
})
