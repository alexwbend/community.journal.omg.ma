// annonces.gov.ma (the SGG's announcements platform, run by the Imprimerie officielle): where the
// Bulletin officiel's announcement bulletins are published, and the reachability of this vantage.
// Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): https://annonces.gov.ma
// answers (200; www.annonces.gov.ma redirects to it), a plain server-rendered site in Arabic.
// robots.txt allows everything ("User-agent: *" / "Disallow:"). The hostname sgg.gov.ma's
// homepage links (www.annonceslegales.gov.ma) serves a certificate for *.annonces.gov.ma and
// does not answer under its own name (TLS name mismatch), so the module reads annonces.gov.ma,
// the platform's live host. No challenge, no login, no geo-fence.
//
// What the corpus takes from it: the Bulletin officiel des annonces légales, judiciaires et
// administratives (BOAL) — the Arabic bulletin the Imprimerie officielle publishes every
// Wednesday for the announcement half of the official journal.
//
// The listing (probed 2026-12-10): /bulletins-officiels is one server-rendered table, 24 rows a
// page, paginated ?page=N and walked by following the pager's rel="next" (26 pages, 622 issues,
// numbers 5332..5953, dates 2015-01-07..2026-12-02 at probe time; ?annee=YYYY and ?numero=N
// filter it). Each row carries the issue number, its publication date (dd/mm/yyyy) and one PDF
// at /bulletins-officiels/<file>.pdf — the file ids span 1..641 at probe (622 files, one per
// issue, in no order the issue numbers follow): they are the server's own storage names, not
// the issue numbers, which is why the file path is the document's identity.
// The PDFs are large (10–20 MB an issue) and have a text layer (5952: 20 pages, read by
// pdftotext).
//
// The other announcement bulletin, the BOACF (Bulletin officiel des annonces relatives à
// l'immatriculation foncière, the land-registration announcements), has no public listing this
// vantage can walk: sgg.gov.ma's BulletinOfficiel page lists only the general and conventions
// editions; the annonces platform's table is the BOAL alone (?numero=1454 answers no row); and
// ANCFCC's Publications page lists no bulletin. sgg.gov.ma's homepage carousel links only the
// latest BOACF issue (/BO/AR/3111/2026/BOACF_1454.pdf, n° 1454, 11.11.2026 at probe time) with
// no history behind it, so a missed week could never be recovered. The module therefore
// acquires the BOAL only; the foncière half of the coverage target stays open until a listing
// route exists.
import { key } from "../shared/regulators"

export const PORTAL = "annonces.gov.ma"
export const SITE = "https://annonces.gov.ma"

// The BOAL listing: one page, paginated by rel="next" (index.ts).
export const LISTING = "/bulletins-officiels"

// R2 key of a document's file: `regulators/annonces.gov.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
