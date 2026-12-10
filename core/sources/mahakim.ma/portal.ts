// mahakim.ma (بوابة محاكم, the courts' portal of the Ministry of Justice: cours d'appel,
// tribunaux, their services and announcements): where it lives, and the reachability of this
// vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.mahakim.ma
// resolves (197.230.184.134) and TCP 443 answers, but every route serves an F5 BIG-IP
// JavaScript challenge (TSPD, APM_DO_NOT_TOUCH) instead of content, robots.txt included. The
// full probe history sits in index.ts's header; no listing route and no document shape have
// been readable behind the challenge.
//
// What the corpus would take from it: the decisions the cours d'appel and tribunaux publish,
// as files, once the portal serves real HTML to this vantage. Until then the module probes and
// defers (index.ts) and lists nothing.
import { key } from "../shared/regulators"

export const PORTAL = "mahakim.ma"
export const SITE = "https://www.mahakim.ma"

// R2 key of a document's file: `regulators/mahakim.ma/<slug>-<hash12>.pdf`
// (shared/regulators). Nothing is stored while the listing defers; kept so the archive and
// text passes are ready the day it lists something.
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
