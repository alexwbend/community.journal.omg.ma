// oc.gov.ma (Office des Changes, the foreign-exchange authority): where its publications
// live, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.oc.gov.ma
// answers from this vantage (HTTP 200, a Drupal site in French, Arabic and English); the bare
// oc.gov.ma host does not resolve (only www does). robots.txt allows every content route (it
// disallows /core/, /profiles/, /admin/, /search/ and the account pages only). Nothing blocks
// a pass: no challenge, no login, no geo-fence.
//
// What the corpus takes from it: the regulatory documents the French /fr/reglementations
// listing presents as PDF files (circulaires, instructions, lois et dahirs, décrets, arrêtés
// et décisions) — the Office's exchange-control corpus. Its news, press area, studies and
// publications are not regulatory documents and stay out; the Arabic listing
// (/ar/reglementations) listed no documents at probe time.
//
// The listing (probed 2026-12-10): one Drupal view at /fr/reglementations, paginated
// ?page=N (0-based; 5 pages, 44 entries, 55 distinct PDF files at probe time). The category
// facets (?field_categorie_reglementation_target_id=38 lois et dahirs, 40 instructions,
// 41 circulaires, 39 décrets/arrêtés/décisions, 43 autres) select the same entries; the
// unfiltered listing already carries them all.
import { key } from "../shared/regulators"

export const PORTAL = "oc.gov.ma"
export const SITE = "https://www.oc.gov.ma"

// The listing the pass walks: every page of it (?page=N).
export const LISTING = "/fr/reglementations"

// R2 key of a document's file: `regulators/oc.gov.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
