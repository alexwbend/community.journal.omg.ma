// cspj.ma (Conseil supérieur du pouvoir judiciaire): where its case-law portal lives, and the
// reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): the portal
// juriscassation.cspj.ma resolves (81.192.6.147) but TCP 80 and 443 never answer; cspj.ma and
// www.cspj.ma resolve too (81.192.10.22, 81.192.6.158) and never answer either. The full probe
// history sits in index.ts's header; no listing route has been read live, and the routes the
// portal serves are known only from the Wayback Machine's index of it (index.ts).
//
// What the corpus would take from it: the Cour de cassation's decisions and rulings (its
// administrative chamber included), as the portal publishes them. Until a route answers the
// module probes and defers (index.ts) and lists nothing.
import { key } from "../shared/regulators"

export const PORTAL = "cspj.ma"
export const SITE = "https://juriscassation.cspj.ma"

// R2 key of a document's file: `regulators/cspj.ma/<slug>-<hash12>.pdf` (shared/regulators).
// Nothing is stored while the listing defers; kept so the archive and text passes are ready
// the day it lists something.
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
