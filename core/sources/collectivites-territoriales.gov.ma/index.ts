// Source: the Bulletin officiel des collectivités territoriales (BOCT) as
// collectivites-territoriales.gov.ma lists it, in its French and Arabic editions (portal.ts
// records the routes, the reachability and the pnct.ma blocker). The pass walks both bulletin
// pages once, reads every issue file they link, and reconciles the result with the stored
// RegulatorDocument rows (shared/regulators: new ones created, changed entries flagged).
// Running it twice is harmless. The `collectivites-territoriales.gov.ma` DAG
// (pipeline/dags/collectivites-territoriales.gov.ma.yaml) runs it daily, then archives the
// PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/collectivites-territoriales.gov.ma/index.ts
import { fold } from "../../services/regulators/fold"
import { decod, done, fetchBody, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

const HOST = new URL(SITE).host

// The months the listing titles write, as fold leaves them: it drops the Latin accents and the
// Arabic hamzas alike (أبريل reads ابريل). The site spells some months two ways (نونبر/نوفمبر,
// دجنبر/ديسمبر), so both are listed.
const MONTHS: Record<string, number> = {
    janvier: 1,
    fevrier: 2,
    mars: 3,
    avril: 4,
    mai: 5,
    juin: 6,
    juillet: 7,
    aout: 8,
    septembre: 9,
    octobre: 10,
    novembre: 11,
    decembre: 12,
    يناير: 1,
    فبراير: 2,
    مارس: 3,
    ابريل: 4,
    ماي: 5,
    يونيو: 6,
    يوليوز: 7,
    غشت: 8,
    شتنبر: 9,
    اكتوبر: 10,
    نوفمبر: 11,
    نونبر: 11,
    ديسمبر: 12,
    دجنبر: 12,
}

// The date a row's words carry: "du 30 novembre 2026", "بتاريخ 30 نونبر 2026", with or without
// a space between the month and the year ("12 دجنبر2014"). A row without a written month stays
// undated, which the listing allows.
function dateOf(text: string): Date | undefined {
    const written = fold(text).match(/(\d{1,2})\s*(\p{L}+)\s*(\d{4})/u)
    if (!written) return undefined
    const month = MONTHS[written[2]!]
    if (!month) return undefined
    return new Date(Date.UTC(Number(written[3]), month - 1, Number(written[1])))
}

// The file's id: its path within the portal, decoded. A link that leaves the portal (the former
// pnct.ma host) keeps its host in the id: the two editions list same-named files, and a bare
// path would fold them into one document.
function idOf(url: URL): string {
    const path = decod(url.pathname)
    return url.host === HOST ? path : `${url.host}${path}`
}

// The rows of the bulletin's list name the Bulletin; the introduction's framework decree does
// not (and sits outside the list anyway).
function isIssue(text: string): boolean {
    return /bulletin officiel/i.test(text) || text.includes("الجريدة الرسمية")
}

// One bulletin page: each <li> is one issue row, and a row may hold its title split over
// several anchors (the site writes "Le Bulletin Officiel" / "n°41" / "du 10 octobre 2020" as
// three links), some of them the same file repeated, some a second file of the issue. Every
// distinct PDF the row links becomes one listed document, titled with the row's whole text.
function parse(section: string, html: string): Listed[] {
    const listed: Listed[] = []
    const ids = new Set<string>()
    for (const row of html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const title = stripLine(row[1]!)
        if (!isIssue(title)) continue
        const date = dateOf(title)
        for (const anchor of row[1]!.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>/gi)) {
            const href = anchor[1]!.replace(/&amp;/g, "&")
            if (!/\.pdf(?:$|[?#])/i.test(href)) continue
            const url = new URL(href, SITE)
            const id = idOf(url)
            if (ids.has(id)) continue
            ids.add(id)
            listed.push({ id, title, section, date, url: url.toString() })
        }
    }
    return listed
}

async function walk(listing: Listing): Promise<Listed[]> {
    const listed = parse(listing.section, await fetchBody(new URL(listing.path, SITE).toString()))
    console.log(`regulators ${PORTAL}: ${listing.section} read (${listed.length} documents)`)
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    for (const listing of LISTINGS) listed.push(...(await walk(listing)))
    await reconcile(PORTAL, listed)
    return 0
})
