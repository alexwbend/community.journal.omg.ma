// cese.ma (Conseil économique, social et environnemental du Royaume du Maroc): where its
// publications live, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): the apex cese.ma does
// not resolve from this vantage; www.cese.ma answers (HTTP 200, a WordPress site built with
// Elementor, served through Cloudflare), and its PDF files download as application/pdf. No
// challenge, login or geo-fence was met on the pages or the files. robots.txt (Cloudflare's
// managed block, then Yoast's) allows every route for `User-agent: *` and declares the
// sitemaps; it disallows named AI crawlers (ClaudeBot, CCBot, Bytespider, …) and carries
// `Content-Signal: search=yes, ai-train=no, use=reference`. The mentions légales state that the
// CESE holds the copyright of the site's content and forbid its reproduction without express
// authorization.
//
// What the corpus takes from it: the documents of the five documentation sections the site
// publishes as pages of its `doc` post type (…/docs/<slug>/), each page carrying the document's
// own PDF files (Arabic and French editions, synthesis notes, an English summary). The news
// posts (actualités) and the institutional pages are HTML announcements, not files, and stay
// out. The Conseil de gouvernement's communiqués and meeting records are not published here:
// they are the SGG's, on sgg.gov.ma's governmental-work page.
//
// The listing routes (probed 2026-12-10): /avis-et-rapports/, /rapports-annuels/,
// /etudes-enquetes/, /auto-saisines/ and /saisines/, paginated WordPress-style as
// /<section>/<N>/. The grid's own querydata gives the counts at probe time: 137, 15, 4, 93 and
// 44 entries, 23, 3, 1, 16 and 8 pages, 6 entries a page (4 for études). Their union is exactly
// the 156 French doc pages of the site's docs sitemap (probed too), so these five sections are
// the whole French documentation. The Arabic listing mirrors (/ar/…) add a handful of files
// only the Arabic doc pages carry (7 of the 690 probed), left out like anrt.ma's Arabic mirror:
// the French doc pages already link the Arabic edition of each document, and
// RegulatorDocument has no language column.
//
// Volumes at probe time: 156 doc pages, 690 distinct PDF files (one page carries 1 to 6),
// about 730 MB in all (sampled with ranged GETs).
import { key } from "../shared/regulators"

export const PORTAL = "cese.ma"

// The institution's site, reachable as is.
export const SITE = "https://www.cese.ma"

// A listing of the site: the documentation page the module runs over (its grid paginated as
// /<path><N>/) and the section name its documents carry.
export interface Listing {
    path: string
    section: string
}

export const LISTINGS: Listing[] = [
    { path: "/avis-et-rapports/", section: "avis-et-rapports" },
    { path: "/rapports-annuels/", section: "rapports-annuels" },
    { path: "/etudes-enquetes/", section: "etudes-enquetes" },
    { path: "/auto-saisines/", section: "auto-saisines" },
    { path: "/saisines/", section: "saisines" },
]

// R2 key of a document's file: `regulators/cese.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
