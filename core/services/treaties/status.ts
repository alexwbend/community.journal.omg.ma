// The status of the treaties whose texts the corpus holds: not whether a treaty was approved
// (the Bulletin officiel publishes the loi portant approbation), but whether it binds Morocco
// (signed, instrument deposited, in force, reservations, denunciation). The two diverge: a treaty
// can be approved and published and never enter into force, or bind with reservations that change
// its meaning, so a status is never inferred from the approval law.
//
// The reviewed table is status.yaml beside this file (issue #19): the MFA publishes no register
// of treaty status today, so the facts are reviewed by hand from the sources that do state them
// (the UN Treaty Collection for UN-registered treaties) and each fact keeps its source. A treaty
// with no dated fact is explicitly `unknown`, with the reason, and isInForce() answers false for
// it: an unknown status is never read downstream as being in force.
//
// Linkage is by the approval instrument's own number (Entry.textNumber of the conventions
// editions), falling back to its title: the entry finds the treaty's status (approvalLink), and
// the treaty names the entry (approvalTextNumber/approvalTitle).
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

// A dated fact of a treaty's life, as a source states it.
export type TreatyEventKind =
    | "signed"
    | "approved"
    | "ratified"
    | "deposited"
    | "in-force"
    | "provisional-application"
    | "reservation"
    | "denunciation"
    | "objection"

export const KINDS: TreatyEventKind[] = [
    "signed",
    "approved",
    "ratified",
    "deposited",
    "in-force",
    "provisional-application",
    "reservation",
    "denunciation",
    "objection",
]

export interface TreatyEvent {
    kind: TreatyEventKind
    date: string // the day the source states, YYYY-MM-DD
    source: string // the URL or citation the fact comes from
    note?: string
}

export interface Treaty {
    id: string
    title: string
    unNumber?: string // the UN Treaty Series registration number, when registered
    approvalTextNumber?: string // Entry.textNumber of the loi portant approbation
    approvalTitle?: string // the entry's title, when it printed no number
    events: TreatyEvent[]
    unknown?: { reason: string; source?: string } // why no status fact is known
}

// The table as written: `treaties` is a list of Treaty records (see status.yaml).
export function load(text: string): Treaty[] {
    const raw = parse(text) as { treaties?: Treaty[] } | null
    return raw?.treaties ?? []
}

const FILE = fileURLToPath(new URL("./status.yaml", import.meta.url))

export function treaties(): Treaty[] {
    return load(readFileSync(FILE, "utf8"))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

// What keeps a record from being read safely: [] when it can be. A record with no event must
// carry an explicit `unknown`; every event must be a known kind, dated, and sourced.
export function validate(treaty: Treaty): string[] {
    const problems: string[] = []
    const id = treaty.id || "(no id)"
    if (!treaty.id) problems.push("a record has no id")
    if (!treaty.title) problems.push(`${id}: no title`)
    if (!treaty.events?.length && !treaty.unknown) problems.push(`${id}: no event and no unknown reason (a status is never inferred)`)
    treaty.events?.forEach((event, at) => {
        if (!KINDS.includes(event.kind)) problems.push(`${id}: event ${at + 1} has an unknown kind ${JSON.stringify(event.kind)}`)
        if (!DAY.test(event.date ?? "")) problems.push(`${id}: event ${at + 1} has no ISO day (${JSON.stringify(event.date)})`)
        if (!event.source) problems.push(`${id}: event ${at + 1} has no source`)
    })
    return problems
}

// Whether the treaty binds Morocco, as the table states it: only an explicit in-force fact
// (not later denounced) says yes. An unknown status is false, never true by default.
export function isInForce(treaty: Treaty): boolean {
    const dated = treaty.events.filter((event) => DAY.test(event.date ?? ""))
    const last = (kind: TreatyEventKind) => dated.filter((event) => event.kind === kind).map((event) => event.date).sort().at(-1)
    const inForce = last("in-force")
    if (!inForce) return false
    const denounced = last("denunciation")
    return !denounced || denounced < inForce
}

// The treaty whose approval instrument an entry of the corpus is: by the entry's text number
// first, then by its title. Null when the table does not record it (the caller reports it).
export function approvalLink(entry: { textNumber?: string | null; title?: string | null }, table: Treaty[]): Treaty | null {
    const number = entry.textNumber?.trim()
    if (number) {
        const byNumber = table.find((treaty) => treaty.approvalTextNumber?.trim() === number)
        if (byNumber) return byNumber
    }
    const title = entry.title?.trim()
    if (!title) return null
    return table.find((treaty) => treaty.approvalTitle?.trim() === title) ?? null
}
