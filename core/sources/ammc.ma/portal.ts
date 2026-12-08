// ammc.ma (Autorité Marocaine du Marché des Capitaux): where its publications live, and the
// reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-08 coverage run, GET-only): the issue's
// `ammc.gov.ma` no longer exists — the gov.ma zone answers NXDOMAIN (authoritatively, stable
// over retries). The AMMC's live site is https://www.ammc.ma (Drupal), and it reaches this
// vantage without any block: that is where this module reads.
//
// What the corpus takes from it: the documents its two regulation-facing listings carry —
// every circular (both states the site distinguishes: en vigueur, abrogée) and every decision
// (its seven decision categories). Communiqués de presse are announcements, not files; they
// stay out (the listing rows below all end in a file on the site).
import { key } from "../shared/regulators"

export const PORTAL = "ammc.ma"
export const SITE = "https://www.ammc.ma"

// A listing of the site: the page the module runs over, and the query the pages follow (the
// circulation states filter by field_etat_value, the decision pages page plainly).
export interface Listing {
    path: string
    query?: Record<string, string>
    section: string
}

export const LISTINGS: Listing[] = [
    {
        path: "/fr/reglementations/circulaires",
        query: { field_etat_value: "0" },
        section: "reglementations/circulaires:en-vigueur",
    },
    { path: "/fr/reglementations/circulaires", query: { field_etat_value: "1" }, section: "reglementations/circulaires:abrogee" },
    { path: "/fr/decisions/sanctions", section: "decisions/sanctions" },
    { path: "/fr/decisions/sanctions-disciplinaires", section: "decisions/sanctions-disciplinaires" },
    { path: "/fr/decisions/sanctions-pecuniaires", section: "decisions/sanctions-pecuniaires" },
    { path: "/fr/decisions/radiations", section: "decisions/radiations" },
    { path: "/fr/decisions/derogations", section: "decisions/derogations" },
    { path: "/fr/decisions/penalites-retard", section: "decisions/penalites-retard" },
    { path: "/fr/decisions/autres", section: "decisions/autres" },
]

// R2 key of a document's file: `regulators/ammc.ma/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
