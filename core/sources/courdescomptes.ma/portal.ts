// courdescomptes.ma (the Cour des comptes of Morocco): where its publications live, how their
// pages list the files, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only, never defeated):
//
//   * courdescomptes.ma and www.courdescomptes.ma resolve (Cloudflare) and
//     https://www.courdescomptes.ma answers 200 from this vantage: no DNS geo-fence, no
//     JavaScript challenge, no login. The site is WordPress (Yoast, WPML, a public wp-json),
//     and every listing it serves is server-rendered HTML, so no browser is needed.
//   * robots.txt (Yoast) disallows nothing for User-agent * and points at sitemap_index.xml;
//     the publication sitemap carries the corpus (98 French pages, plus their ar and en
//     translations), which is how the listing below was checked against the site's own index.
//   * The /publications/ listing carries all 98 entries of the "publication" corpus on one
//     page (the 10/20/Tout control is client-side): no pager to follow. The French listing is
//     the one walked, as bam.ma reads the French pages of bkam.ma: the ar listing redirects to
//     a presentation page, and the ar/en translations (sitemap: 98 ar, 30 en) are not listing
//     routes but per-publication translations whose pages link their own-language file
//     versions (probed: the 2018 annual report's ar page lists the Arabic volumes where the
//     French page lists the French ones) — a later extension can add them, this module does not.
//
// What the corpus takes: the documents of that publication corpus, in its categories
// (rapports annuels, thématiques et particuliers, rapports sur les partis politiques,
// synthèses des missions CRC, arrêts, référés, formulaire) — every PDF a publication page
// links, under /wp-content/uploads/ (older ones under /upload/_ftp/): 359 files across the 98
// pages, probed 2026-12-10. What stays out: the ar/en translations' own file versions (above),
// the communiqués, actualités and avis (announcements; the communiqués de presse page's PDFs
// are press releases), the non-PDF attachments (a .zip, the infographics), and the pages'
// links to sgg.gov.ma's Bulletin officiel (the gazette source already acquires those). Some
// listed files are gone from the server (404, probed): the archive pass reports them missing
// and retries, as shared/regulators documents.
import { decod, key, stripLine, type Listed } from "../shared/regulators"

export const PORTAL = "courdescomptes.ma"

// The institution's own site. No other host serves its publications.
export const SITE = "https://www.courdescomptes.ma"

// The listing the pass walks: one page, every publication of the corpus.
export const LISTING = "/publications/"

// R2 key of a document's file: `regulators/courdescomptes.ma/<slug>-<hash12>.pdf`
// (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}

// One entry of the /publications/ listing: the publication's page, with the date and category
// the listing prints beside its title ("08 Déc. 2026 - Rapport annuel").
export interface Entry {
    url: string
    title: string
    section?: string
    date?: Date
}

// The listing prints French dates: "08 Déc. 2026", "28 Août. 2018" (dot and all).
const MONTHS: Record<string, number> = {
    jan: 0,
    fev: 1,
    mar: 2,
    avr: 3,
    mai: 4,
    juin: 5,
    juil: 6,
    aout: 7,
    sep: 8,
    oct: 9,
    nov: 10,
    dec: 11,
}

export function parseDate(value: string): Date | undefined {
    const match = value.match(/(\d{1,2})\s+([\p{L}.]+)\s+(\d{4})/u)
    if (!match) return undefined
    const month = MONTHS[fold(match[2]!)]
    if (month === undefined) return undefined
    return new Date(Date.UTC(Number(match[3]), month, Number(match[1])))
}

function fold(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\./g, "")
        .trim()
        .toLowerCase()
}

// The entries of /publications/: each anchor carries the date, the category and the title in
// that order. Probed: the pattern matches all 98 entries of the page.
export function parseListing(html: string): Entry[] {
    const entries: Entry[] = []
    const pattern =
        /<a href="([^"]+\/publication\/[^"]+)">\s*<p><time>([^<]+)<\/time>\s*-\s*<span>([^<]*)<\/span><\/p>\s*<h2 class="h1">([\s\S]*?)<\/h2>/g
    for (const match of html.matchAll(pattern)) {
        entries.push({
            url: match[1]!,
            title: stripLine(match[4]!),
            section: stripLine(match[3]!) || undefined,
            date: parseDate(match[2]!),
        })
    }
    return entries
}

// The files of one publication page: every PDF the page links on the institution's own site,
// as a RegulatorDocument row reads them. Two link shapes are served (probed across the 98
// pages): the gdoc blocks' icon handlers, `open_doc('…')`, whose file title is the block's
// `<h2>` (always in the same block, verified), and plain anchors in the body, whose text names
// the file. A file listed twice on one page is kept once.
export function parseFiles(html: string, publication: Entry): Listed[] {
    const files: { url: string; label: string }[] = []

    let heading = ""
    for (const token of html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>|open_doc\('([^']+)'\)/g)) {
        if (token[1] !== undefined) heading = stripLine(token[1])
        else files.push({ url: token[2]!, label: heading })
    }

    for (const anchor of html.matchAll(/<a\s[^>]*href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        files.push({ url: anchor[1]!, label: stripLine(anchor[2]!) })
    }

    const listed = new Map<string, Listed>()
    for (const file of files) {
        const url = new URL(file.url, SITE)
        if (url.host !== new URL(SITE).host) continue
        if (!url.pathname.toLowerCase().endsWith(".pdf")) continue
        const id = decod(url.pathname)
        if (listed.has(id)) continue
        listed.set(id, {
            id,
            title: file.label || publication.title,
            section: publication.section,
            date: publication.date,
            url: url.toString(),
        })
    }
    return [...listed.values()]
}
