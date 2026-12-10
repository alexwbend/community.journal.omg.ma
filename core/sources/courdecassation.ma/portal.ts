// courdecassation.ma (the Cour de cassation, Morocco's supreme court): where it lives, and the
// reachability of this vantage. Plain TypeScript with no Bun API.
//
// Reachability record (probes of the 2026-12-10 coverage run, GET-only): www.courdecassation.ma
// resolves to 81.192.4.178 (and a private 192.168.2.2, published by mistake), but TCP 80 and
// 443 never answer; the apex has no address record (mail only). The full probe history sits in
// index.ts's header; there is no listing route to read and no document shape to see yet.
//
// What the corpus would take from it: the court's decisions and rulings, as files the site
// publishes, once a route answers. Until then the module probes and defers (index.ts) and
// lists nothing.
import { key } from "../shared/regulators"

export const PORTAL = "courdecassation.ma"
export const SITE = "https://www.courdecassation.ma"

// R2 key of a document's file: `regulators/courdecassation.ma/<slug>-<hash12>.pdf`
// (shared/regulators). Nothing is stored while the listing defers; kept so the archive and
// text passes are ready the day it lists something.
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
