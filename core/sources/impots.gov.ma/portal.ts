// impots.gov.ma (Direction Générale des Impôts, Morocco's tax administration): where its
// publications live, and the reachability of this vantage. Plain TypeScript with no Bun API.
// The full probe record is in index.ts's header.
//
// `impots.gov.ma`, the domain the issue names, does not resolve from this vantage (its own
// zone answers only from Morocco). The DGI's public portal is reachable at www.tax.gov.ma,
// and its Documentation-fiscale navigation page serves the notes-circulaires listing in plain
// HTML even though the WCM area behind it answers with an F5 BIG-IP JavaScript challenge.
import { key } from "../shared/regulators"

export const PORTAL = "impots.gov.ma"

// The DGI's public portal: the reachable route to its publications.
export const SITE = "https://www.tax.gov.ma"

// The portal's navigation page for the notes circulaires: the listing pass reads it once.
// (The WCM area it fronts, /wps/wcm/connect/dgi-fr/dgi-vfr/documentation fiscale2/notes
// circulaires, is the F5-challenged one; this facade serves the same rows as plain HTML.)
export const LISTING = "/wps/portal/DGI/Documentation-fiscale/Notes-circulaires"

// R2 key of a document's file: `regulators/impots.gov.ma/<slug>-<hash12>.pdf`
// (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
