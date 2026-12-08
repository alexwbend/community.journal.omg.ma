// bam.ma (Bank Al-Maghrib): where its publications live, and the reachability of this vantage.
// Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-08 coverage run, GET-only): the `bam.ma` DNS zone
// is delegated to dns1/2/3.bkam.ma (62.251.188.175, 41.137.246.175, ...) which answer only from
// within Morocco — `www.bam.ma` does not resolve, and neither do any hosts of the zone. That
// is the geo-block the issue knew. The bank itself, however, serves the very same publications
// from https://www.bkam.ma (CloudFront), reachable from anywhere: that is the fetch route this
// module reads, and no workaround other than the portal's own site is used.
//
// What the corpus takes from it: the regulatory documents its pages list as files — the
// exchange-market circulars and the circulating decisions of the "Trouvez l'information
// concernant" reglementation pages. Communiqués are HTML pages, not files, and stay out; the
// institutionnelles (annual reports) are not regulatory documents either.
import { key } from "../shared/regulators"

export const PORTAL = "bam.ma"

// The bank's own site, the reachable route to its publications.
export const SITE = "https://www.bkam.ma"

// The pages the listing pass walks. An anchor to a file under /fr/content/download/ is one
// document; its link text is its title (file extensions other than .pdf are out of corpus).
export const PAGES = [
    "/fr/Trouvez-l-information-concernant/Reglementation/Marche-de-changes/Circulaires/Marche-de-changes",
    "/fr/Trouvez-l-information-concernant/Reglementation/Marche-monetaire/Interventions-de-bank-al-maghrib-sur-le-marche-monetaire",
    "/fr/Trouvez-l-information-concernant/Reglementation/Systemes-et-moyens-de-paiement",
    "/fr/Trouvez-l-information-concernant/Reglementation/Statut-et-missions",
] as const

// R2 key of a document's file: `regulators/bam.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
