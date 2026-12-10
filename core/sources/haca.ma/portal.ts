// haca.ma (Haute Autorité de la Communication Audiovisuelle): where its documents live, and
// the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): `haca.ma` and
// `www.haca.ma` resolve to 81.192.4.83, and https://www.haca.ma/ answers 200 (Drupal 7) from
// this vantage: no geo-fence, no JavaScript challenge, no login. Port 80 does not answer
// (connection refused), so the site's older absolute http://www.haca.ma/... links are read
// over https, where the same files are served (probed: an old AVIS PDF, 409 KB, 200).
// robots.txt is Drupal's default: content paths are allowed, only /includes, /misc,
// /modules, /profiles, /scripts, /themes and the admin/user/search paths are disallowed, and
// it asks Crawl-delay: 10 — the module's listing pass reads one page at a time and pauses
// between requests (HACA_PACE_MS in index.ts).
//
// What the corpus takes from it: the documents the authority publishes as files, all PDFs
// on the French site (/ar mirrors the same in Arabic; the corpus reads French, as for every
// portal):
//
//   decisions            the CSCA's individual decisions, the whole paginated listing
//                        (/fr/decisions: 35 pages of 10, probed page 0 and the last, page 34)
//   avis                 the CSCA's avis (the leaf list /fr/décision links)
//   decisions-normatives the normative decisions: Normes and Recommandations (leaf lists
//                        linked by /fr/décisions-normatives; 44 and 9 file links probed)
//   decrets-et-arretes   texts around audiovisual communication and other texts (leaf lists
//                        linked by /fr/décrets-et-arrêtés)
//   rapports-*          the pluralism reports (paginated, 7 pages), the studies, the annual
//                        reports, and the library
//
// Out of corpus: the communiqués and the documentation section (news and articles in HTML,
// no files), and the section index pages that only re-link other sections. The listing's
// <time> is the item's publication date on the site, not the decision's own date (shown in
// prose), so no date is stored rather than guessing.
import { key } from "../shared/regulators"

export const PORTAL = "haca.ma"

export const SITE = "https://www.haca.ma"

// A listing the module walks: the page, and the section name stored on its documents.
export interface Listing {
    path: string
    section: string
}

// The listing pages. Each page's main region is read for PDF links, and its /fr/node/N links
// are followed one level down (the section indexes carry no file themselves), then its pager
// is walked. Index pages that only re-link other sections are not listed.
export const PAGES: Listing[] = [
    { path: "/fr/decisions", section: "decisions" },
    { path: "/fr/décision", section: "avis" },
    { path: "/fr/décisions-normatives", section: "decisions-normatives" },
    { path: "/fr/décrets-et-arrêtés", section: "decrets-et-arretes" },
    { path: "/fr/rapports-pluralisme", section: "rapports-pluralisme" },
    { path: "/fr/rapports-etudes", section: "rapports-etudes" },
    { path: "/fr/rapport-annuel", section: "rapport-annuel" },
    { path: "/fr/bibliotheque", section: "bibliotheque" },
]

// R2 key of a document's file: `regulators/haca.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
