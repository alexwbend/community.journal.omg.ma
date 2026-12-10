// autt.ma (Agence Urbaine de Taza-Taounate): where its urban-planning documents live, and the
// reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.autt.ma answers
// from this vantage (HTTP 200, a Drupal site in French and Arabic). robots.txt allows
// /service_documents/ and /DocumentsAUT/ (it disallows only Drupal's core paths, admin, search,
// the user auth pages and media/oembed). No login, challenge or geo-fence was met, and the PDFs
// download as real PDFs (a 9.3 MB PA plan graphique, %PDF-1.6, verified live).
//
// What the corpus takes from it: every PDF file of the agency's "Documents d'urbanisme
// homologués" table, one row per document and file. At probe time the table carried 105
// homologated documents (78 plans d'aménagement, 4 plans d'aménagement sectoriels, 22 plans de
// développement des agglomérations rurales, 1 SDAU) and 382 PDF links, all distinct: each
// document's décision d'homologation (linked from its Date BO), its plan graphique, its
// règlement, and a note de présentation when it has one. The table is server-rendered whole (no
// pager; its filters are a POST form, and the unfiltered page lists everything). The Arabic
// mirror of the page is 404 at probe time, so only the French listing is read.
//
// Probed and not taken: /contenu/homologation-des-documents announces the BO publication of
// homologation decrees (the same documents, one page), /service_documents/lois_urbanisme.php
// carries the laws of urbanism (texts, not plans), and /service_documents/rapports_etudes.php
// holds no plan. The ministry's site (www.matnuhpv.gov.ma, formerly mhpv.gov.ma) describes the
// four documents d'urbanisme without publishing any file, and urbanisme.gov.ma does not resolve
// from this vantage (its nameservers time out): the urban agencies' sites are where the
// documents themselves are published.
import { key } from "../shared/regulators"

export const PORTAL = "autt.ma"

// The agency's own site, reachable as is.
export const SITE = "https://www.autt.ma"

// The "Documents d'urbanisme homologués" table: every urbanism document the agency has
// homologated in its ressort, commune by commune (the page's filters are a POST form and do
// not narrow the listing read here).
export const LISTING = "/service_documents/documents_homologues.php"

// R2 key of a document's file: `regulators/autt.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
