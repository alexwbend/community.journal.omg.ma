// anrt.ma (Agence Nationale de Réglementation des Télécommunications): where its publications
// live, and the reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.anrt.ma answers
// every /reglementation page with 200 (a Drupal site), and its PDF files download as
// application/pdf from this vantage. robots.txt allows the content paths (it disallows only
// /admin, /search, /user, /media/oembed and the Drupal code directories). No login, challenge
// or geo-fence was met.
//
// What the corpus takes from it: the regulatory documents the /reglementation pages list as
// PDF files — decisions, arrêtés, lois, décrets, cahiers des charges and the operator
// conventions. The French listing is read; /ar mirrors it with the Arabic edition of each
// document as a separate file and /en mirrors the French files, so reading them too would add
// only the Arabic editions (left out of this pass: RegulatorDocument has no language column).
// Communiqués and actualités are HTML pages, not files, and stay out; observatoires,
// publications and appels d'offres are not regulatory documents.
import { key } from "../shared/regulators"

export const PORTAL = "anrt.ma"

// The authority's own site, reachable as is.
export const SITE = "https://www.anrt.ma"

// A listing of the site: the page the pass walks (with its Drupal pager, `?page=N`) and the
// section recorded for its documents. These are the /reglementation pages the portal's own
// hub and sitemap list (probed 2026-12-10); several are empty today and stay listed, so a
// document added there is not missed.
export interface Listing {
    path: string
    section: string
}

export const LISTINGS: Listing[] = [
    { path: "/reglementation/decisions", section: "decisions" },
    { path: "/reglementation/arretes", section: "arretes" },
    { path: "/reglementation/lois/telecommunications", section: "lois/telecommunications" },
    { path: "/reglementation/lois/autres-lois", section: "lois/autres-lois" },
    { path: "/reglementation/decrets-reglementaires/telecommunications", section: "decrets-reglementaires/telecommunications" },
    { path: "/reglementation/decrets-reglementaires/autres-decrets", section: "decrets-reglementaires/autres-decrets" },
    { path: "/reglementation/cahiers-des-charges-divers", section: "cahiers-des-charges-divers" },
    { path: "/reglementation/cahiers-des-charges/gmpcs", section: "cahiers-des-charges/gmpcs" },
    { path: "/reglementation/cahiers-des-charges/itissalat-al-maghrib", section: "cahiers-des-charges/itissalat-al-maghrib" },
    { path: "/reglementation/cahiers-des-charges/medi-telecom", section: "cahiers-des-charges/medi-telecom" },
    { path: "/reglementation/cahiers-des-charges/service-universel", section: "cahiers-des-charges/service-universel" },
    { path: "/reglementation/cahiers-des-charges/vsat", section: "cahiers-des-charges/vsat" },
    { path: "/reglementation/cahiers-des-charges/wana-corporate", section: "cahiers-des-charges/wana-corporate" },
    { path: "/reglementation/3rp", section: "3rp" },
    { path: "/reglementation/al-hourria-telecom-sa", section: "al-hourria-telecom-sa" },
    { path: "/reglementation/cires-telecom", section: "cires-telecom" },
    { path: "/reglementation/moratel", section: "moratel" },
    { path: "/reglementation/orbcomm-maghreb", section: "orbcomm-maghreb" },
    { path: "/reglementation/sadv-0", section: "sadv-0" },
    { path: "/reglementation/service-universel/cimecom-sa", section: "service-universel/cimecom-sa" },
    { path: "/reglementation/service-universel/itissalat-al-maghrib", section: "service-universel/itissalat-al-maghrib" },
    { path: "/reglementation/service-universel/medi-telecom", section: "service-universel/medi-telecom" },
    { path: "/reglementation/service-universel/wana-corporate", section: "service-universel/wana-corporate" },
    { path: "/reglementation/thuraya-maghreb-sa", section: "thuraya-maghreb-sa" },
    { path: "/reglementation/vsat/cimecom-sa", section: "vsat/cimecom-sa" },
    { path: "/reglementation/vsat/european-datacomm-maghreb-sa", section: "vsat/european-datacomm-maghreb-sa" },
    { path: "/reglementation/vsat/gulfsat-maghreb", section: "vsat/gulfsat-maghreb" },
    { path: "/reglementation/vsat/itissalat-al-maghrib", section: "vsat/itissalat-al-maghrib" },
    { path: "/reglementation/vsat/sadv", section: "vsat/sadv" },
    { path: "/reglementation/vsat/soremar-sarl", section: "vsat/soremar-sarl" },
    { path: "/reglementation/vsat/wana-corporate", section: "vsat/wana-corporate" },
]

// R2 key of a document's file: `regulators/anrt.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
