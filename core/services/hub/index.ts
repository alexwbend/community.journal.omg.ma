// The work hub: one legal work, and all its expressions across sources — and the relations
// between works. Computed from the registry (services/registry, SourceDocument) and the edges
// other stages already read (CrossCheck, DecisionAct, Ref); written by the hub stage
// (enrichers/hub.ts) into its own two tables, WorkResolution and WorkRelation (schema.prisma).
//
// The resolution is deterministic, and never guesses:
//
//   1. number and type   a reference names a declared name and a number; the works that answer
//                        are those of that name whose number, normalized (numberKey), is the same.
//   2. then date         only when several works answer, and only when the evidence carries a
//                        date of its own: the works that date leaves are kept.
//   3. exactly one       one work left: resolved. None: unmatched. Several: ambiguous — every
//                        candidate is recorded for review, none is picked.
//
// Who may answer (the pool): works whose identity comes from the source that publishes them — the
// Bulletin officiel's acts (registry entries, identified, nationally numbered: no actor), and the
// laws their dahirs promulgate (a dahir promulgating a law carries it as an attachment,
// services/akn/prompt.md; its title names it). Reposts (adala, the regulator and procurement
// portals) never seed a work: they only attach to one.
//
// Pure: nothing here reads the database, storage or network.
import { createHash } from "node:crypto"
import { type Language, LANGUAGES, NAMES, type Name, expressionIri, isName, numberOf, parseWorkIri, workIri } from "../akn/vocabulary"

// ── numbers ──────────────────────────────────────────────────────────────────────────────────

const ARABIC_DIGITS = /[٠-٩۰-۹]/g

function latinDigits(value: string): string {
    return value.replace(ARABIC_DIGITS, (digit) => {
        const code = digit.charCodeAt(0)
        return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660)
    })
}

// A number as the hub compares it: the IRI's dashes (numberOf: 2.22.431 → 2-22-431, 297/26 →
// 297-26), Arabic-Indic digits as Latin, and the leading zeros of each numeric segment gone
// (03.23 and 3.23 are one law, 026.26 is 26.26: the zero is typography, the convention DecisionAct
// already writes). Only for comparing: an IRI keeps the number as its source gives it.
export function numberKey(raw: string | null | undefined): string | null {
    if (!raw) return null
    const dashed = numberOf(latinDigits(raw))
    if (dashed === "nn") return null
    return dashed
        .split("-")
        .map((segment) => (/^\d+$/.test(segment) ? String(Number(segment)) : segment.toLowerCase()))
        .join("-")
}

// The reference form of a cited work, as the citation graph's hrefs write it (dateless unless
// the citation carries a date): /akn/ma/act/<name>/[<date>/]<number>. What a relation names before
// it resolves — not an IRI of the vocabulary (a Work IRI has its date).
export function referenceOf(name: string, number: string, date?: string | null): string {
    return ["", "akn", "ma", NAMES[name as Name]?.type ?? "act", name, ...(date ? [date] : []), numberKey(number) ?? numberOf(number)].join("/")
}

const day = (date: Date): string => date.toISOString().slice(0, 10)

// ── the pool: works that may answer ──────────────────────────────────────────────────────────

export interface Candidate {
    work: string // the Work IRI
    name: Name
    date: string // the work's own date, from its IRI
    versions: string[] // the days its known expressions are dated (the gazette issues), sorted
}

export interface Pool {
    byNumber: Map<string, Map<string, Candidate>> // `${name}|${numberKey}` → work → candidate
}

// A registry row the pool may hold: an identified act of the gazette.
export interface Published {
    key: string // the entry's key: ar/6291/1
    work: string
    name: string | null
    actor: string | null
    number: string | null
    date: Date | null
    version: Date | null
    title: string | null
}

// The law a dahir's title says it promulgates: "ظهير شريف رقم 1.14.146 صادر في … بتنفيذ القانون رقم
// 81.14 …", "Dahir n° 1-14-146 du … portant promulgation de la loi n° 81-14 …". Null when the title
// promulgates nothing, or names a law the vocabulary cannot type.
export function promulgated(title: string | null): { name: Name; number: string } | null {
    if (!title) return null
    const text = latinDigits(title)
    const ar = text.match(/بتنفيذ\s+(?:نص\s+)?القانون(\s+التنظيمي|\s*-?\s*الإطار)?\s+رقم\s+(\d[\d./\-]*\d|\d)/)
    if (ar) return { name: ar[1] ? (/التنظيمي/.test(ar[1]) ? "loi-organique" : "loi-cadre") : "loi", number: ar[2]! }
    const fr = text.match(/portant\s+promulgation\s+de\s+la\s+loi(\s+organique|\s*-\s*cadre|\s+cadre)?\s+n\s*[°º]\s*(\d[\d./\-]*\d|\d)/i)
    if (fr) return { name: fr[1] ? (/organique/i.test(fr[1]) ? "loi-organique" : "loi-cadre") : "loi", number: fr[2]! }
    return null
}

// The law a promulgating dahir carries, as its own work: the law's name and number, the dahir's
// date — the convention the converted acts follow (services/akn/examples/6291-1.xml: dahir
// 1-14-146 of 2014-08-22 carries /akn/ma/act/loi/2014-08-22/81-14).
export function attachmentOf(dahir: Published): { work: string; name: Name; number: string } | null {
    if (dahir.name !== "dahir" || !dahir.date) return null
    const law = promulgated(dahir.title)
    if (!law) return null
    return { work: workIri({ country: "ma", type: "act", name: law.name, date: day(dahir.date), number: law.number }), ...law }
}

function add(pool: Pool, candidate: Candidate, number: string) {
    const key = numberKey(number)
    if (!key) return
    const slot = `${candidate.name}|${key}`
    const works = pool.byNumber.get(slot) ?? new Map<string, Candidate>()
    const held = works.get(candidate.work)
    if (held) held.versions = [...new Set([...held.versions, ...candidate.versions])].sort()
    else works.set(candidate.work, { ...candidate, versions: [...candidate.versions] })
    pool.byNumber.set(slot, works)
}

// The pool from the gazette's identified acts: each act, and the law each promulgating dahir
// carries. Acts numbered by a body of their own (an actor) are not nationally numbered: left out.
export function poolOf(acts: readonly Published[]): Pool {
    const pool: Pool = { byNumber: new Map() }
    for (const act of acts) {
        if (act.actor || !isName(act.name) || NAMES[act.name].type !== "act" || !act.number) continue
        const parsed = parseWorkIri(act.work)
        if (!parsed) continue
        const versions = act.version ? [day(act.version)] : []
        add(pool, { work: act.work, name: act.name, date: parsed.date, versions }, act.number)
        const law = attachmentOf(act)
        if (law) add(pool, { work: law.work, name: law.name, date: parsed.date, versions }, law.number)
    }
    return pool
}

export function candidatesOf(pool: Pool, names: readonly string[], number: string | null): Candidate[] {
    const key = numberKey(number)
    if (!key) return []
    const found = new Map<string, Candidate>()
    for (const name of names) for (const candidate of pool.byNumber.get(`${name}|${key}`)?.values() ?? []) found.set(candidate.work, candidate)
    return [...found.values()].sort((a, b) => a.work.localeCompare(b.work))
}

// ── one answer, or none ──────────────────────────────────────────────────────────────────────

export type Outcome = "resolved" | "ambiguous" | "unmatched"

export interface Answer {
    outcome: Outcome
    work: string | null // the one work, when resolved
    candidates: string[] // every work that answered (sorted); several when ambiguous
    rule: "number" | "number+date" | null // what resolved it
}

// Number and type, then date: `narrow` (the evidence's own date, when it has one) is asked only
// when several works answer, and keeps the result only when it leaves exactly one.
export function answer(candidates: readonly Candidate[], narrow?: (candidate: Candidate) => boolean): Answer {
    const works = candidates.map((candidate) => candidate.work)
    if (candidates.length === 0) return { outcome: "unmatched", work: null, candidates: [], rule: null }
    if (candidates.length === 1) return { outcome: "resolved", work: works[0]!, candidates: works, rule: "number" }
    const left = narrow ? candidates.filter(narrow) : []
    if (left.length === 1) return { outcome: "resolved", work: left[0]!.work, candidates: works, rule: "number+date" }
    return { outcome: "ambiguous", work: null, candidates: works, rule: null }
}

// ── 1. expressions of a known work: the reposts ──────────────────────────────────────────────

// A registry row waiting on its work: an adala consolidated version, a regulator's or the
// procurement portal's repost of a national act.
export interface Repost {
    kind: string
    key: string
    name: string | null
    number: string | null
    language: string | null
    version: Date | null // the expression's date (upload, listing)
    published: Date | null // a publication date the source gives besides (adala's gregorianDate), to narrow by
}

export type Attachment = "attached" | "ambiguous" | "unmatched"

export interface Resolution {
    kind: string
    key: string
    outcome: Attachment
    work: string | null
    expression: string | null // the row's Expression IRI under the work, when its language and version are known
    evidence: "crosscheck" | "number" | "number+date" | null
    candidates: string[]
    reason: string | null // why not attached, for review
}

function isLanguage(value: string | null): value is Language {
    return value !== null && value in LANGUAGES
}

// A repost attached when the evidence is unique. `paired` are the works of the gazette texts
// CrossCheck paired the row with (adala only; the pairing is exact on number and language) — the
// first evidence; the number rule is the second, and the two must agree. Zero or several works:
// the row stays pending, and the candidates are recorded.
export function resolveRepost(repost: Repost, paired: readonly string[], pool: Pool): Resolution {
    const base = { kind: repost.kind, key: repost.key }
    const none = (outcome: Attachment, reason: string, candidates: string[] = []): Resolution => ({
        ...base, outcome, work: null, expression: null, evidence: null, candidates: [...new Set(candidates)].sort(), reason,
    })
    const byNumber = repost.name ? candidatesOf(pool, [repost.name], repost.number) : []
    const pairs = [...new Set(paired)].sort()

    let work: string
    let evidence: Resolution["evidence"]
    if (pairs.length > 0) {
        if (pairs.length > 1) return none("ambiguous", "crosscheck pairs several works", [...pairs, ...byNumber.map((c) => c.work)])
        const pair = pairs[0]!
        const pairName = parseWorkIri(pair)?.name ?? null
        if (repost.name && pairName !== repost.name) return none("ambiguous", `crosscheck pairs a ${pairName}, the row is a ${repost.name}`, [pair, ...byNumber.map((c) => c.work)])
        const others = byNumber.filter((candidate) => candidate.work !== pair)
        if (others.length > 0) return none("ambiguous", "crosscheck and number disagree", [pair, ...byNumber.map((c) => c.work)])
        work = pair
        evidence = "crosscheck"
    } else {
        if (!repost.name) return none("unmatched", "no declared name")
        if (!numberKey(repost.number)) return none("unmatched", "no number")
        const published = repost.published ? day(repost.published) : null
        const found = answer(byNumber, published ? (c) => c.date === published || c.versions.includes(published) : undefined)
        if (found.outcome === "unmatched") return none("unmatched", "no work answers")
        if (found.outcome === "ambiguous") return none("ambiguous", "several works answer", found.candidates)
        work = found.work!
        evidence = found.rule
    }
    const expression = isLanguage(repost.language) && repost.version ? expressionIri(work, repost.language, day(repost.version)) : null
    return { ...base, outcome: "attached", work, expression, evidence, candidates: [work], reason: null }
}

// ── 2. relations between works ───────────────────────────────────────────────────────────────

// The relation names. AKN's own where it has one:
//   hasAttachment  <references>/<hasAttachment> (and its inverse attachmentOf): a dahir and the
//                  law it promulgates, carried as its attachment (services/akn/prompt.md)
// Plain, where AKN has none (documented in schema.prisma and openapi.yaml):
//   enactedAs      a bill and the act its adopted text became (AKN keeps a bill's life in its own
//                  <lifecycle>, with no element pointing at the resulting act)
//   judges         a Cour constitutionnelle decision and an act it rules on (DecisionAct)
//   cites          an act and an act it cites (Ref, its inline <ref>): AKN's <activeRef> and
//                  <passiveRef> say *modifies* and *is modified by*, which a citation is not —
//                  those wait for the modifications to be read.
export const RELATIONS = ["hasAttachment", "enactedAs", "judges", "cites"] as const
export type Relation = (typeof RELATIONS)[number]

// Where an edge comes from, for provenance: the registry row (kind, key) that states it, and
// what it cites as it cites it.
export interface Evidence {
    kind: string
    key: string
    cited?: string
}

export interface Edge {
    subject: string // the Work IRI the relation goes out of
    relation: Relation
    target: string // what the source names: a Work IRI, or a reference (referenceOf) to resolve
    outcome: Outcome
    object: string | null // the work it resolved to
    candidates: string[]
    evidence: Evidence[]
}

// The names a bill becomes, once enacted.
export const ENACTED: Partial<Record<Name, Name>> = {
    "projet-de-loi": "loi",
    "proposition-de-loi": "loi",
    "projet-de-loi-organique": "loi-organique",
    "proposition-de-loi-organique": "loi-organique",
    "projet-de-loi-cadre": "loi-cadre",
    "proposition-de-loi-cadre": "loi-cadre",
    "projet-de-decret-loi": "decret-loi",
    "projet-de-decret": "decret",
}

// The names a citation's doctype covers. The citation convention writes every law `loi`
// (DecisionAct says so of organic laws); laws, organic laws and framework laws share one national
// sequence (number.year), so the number still singles one out — or the answer is ambiguous.
export function citedNames(doctype: string | null): Name[] {
    if (!doctype) return []
    if (doctype === "loi") return ["loi", "loi-organique", "loi-cadre"]
    return isName(doctype) && NAMES[doctype].type === "act" ? [doctype] : []
}

// A dahir and the law it carries: stated by its own title, nothing to resolve.
export function attachmentEdge(dahir: Published & { kind: string }): Edge | null {
    const law = attachmentOf(dahir)
    if (!law) return null
    return { subject: dahir.work, relation: "hasAttachment", target: law.work, outcome: "resolved", object: law.work, candidates: [law.work], evidence: [{ kind: dahir.kind, key: dahir.key }] }
}

// A bill and the act it became: same number, the enacted name, an act dated on or after the bill.
export function enactedEdge(bill: { kind: string; key: string; work: string; name: string | null; number: string | null; date: Date | null }, pool: Pool): Edge | null {
    const name = isName(bill.name) ? ENACTED[bill.name] : undefined
    if (!name || !numberKey(bill.number)) return null
    const since = bill.date ? day(bill.date) : null
    const found = answer(candidatesOf(pool, [name], bill.number), since ? (c) => c.date >= since : undefined)
    return { subject: bill.work, relation: "enactedAs", target: referenceOf(name, bill.number!), ...outcomeOf(found), evidence: [{ kind: bill.kind, key: bill.key, cited: bill.number! }] }
}

// A decision and an act it judges (DecisionAct): the ruling says which kind of law, and its number.
export function judgedEdge(decision: { kind: string; key: string; work: string }, act: { kind: string; number: string }, pool: Pool): Edge | null {
    const name: Name = /organique/.test(act.kind) ? "loi-organique" : "loi"
    if (!numberKey(act.number)) return null
    const found = answer(candidatesOf(pool, [name], act.number))
    return { subject: decision.work, relation: "judges", target: referenceOf(name, act.number), ...outcomeOf(found), evidence: [{ kind: decision.kind, key: decision.key, cited: act.number }] }
}

// An act and an act it cites (Ref): the href's doctype and number, then its date when it has one.
// A citation of the act itself, or of the law it carries as its own attachment, is not an edge
// between two works of different documents: left out (null).
export function citedEdge(
    act: { kind: string; key: string; work: string; attachment?: string | null },
    ref: { href: string; targetDoctype: string | null; targetNumber: string | null; targetDate: string | null },
    pool: Pool,
): Edge | null {
    const names = citedNames(ref.targetDoctype)
    if (names.length === 0 || !numberKey(ref.targetNumber)) return null
    const date = ref.targetDate
    const found = answer(candidatesOf(pool, names, ref.targetNumber), date ? (c) => c.date === date : undefined)
    if (found.work && (found.work === act.work || found.work === act.attachment)) return null
    return { subject: act.work, relation: "cites", target: referenceOf(ref.targetDoctype!, ref.targetNumber!, date), ...outcomeOf(found), evidence: [{ kind: act.kind, key: act.key, cited: ref.href }] }
}

function outcomeOf(found: Answer): Pick<Edge, "outcome" | "object" | "candidates"> {
    return { outcome: found.outcome, object: found.work, candidates: found.candidates }
}

// Edges stated more than once (the Arabic and French entries of one dahir, an act citing a law in
// ten articles) are one edge, its evidence the union. Sorted, so a re-run computes the same rows.
export function merge(edges: Iterable<Edge | null>): Edge[] {
    const merged = new Map<string, Edge>()
    for (const edge of edges) {
        if (!edge) continue
        const id = `${edge.subject}\u0000${edge.relation}\u0000${edge.target}`
        const held = merged.get(id)
        if (held) held.evidence.push(...edge.evidence)
        else merged.set(id, { ...edge, evidence: [...edge.evidence] })
    }
    const key = (evidence: Evidence) => `${evidence.kind}\u0000${evidence.key}\u0000${evidence.cited ?? ""}`
    return [...merged.values()]
        .map((edge) => ({ ...edge, evidence: [...new Map(edge.evidence.map((e) => [key(e), e])).values()].sort((a, b) => key(a).localeCompare(key(b))) }))
        .sort((a, b) => `${a.subject}\u0000${a.relation}\u0000${a.target}`.localeCompare(`${b.subject}\u0000${b.relation}\u0000${b.target}`))
}

// Of every column a row stores: the stage's compare, so a re-run writes nothing.
export function hashOf(row: object): string {
    return createHash("sha256").update(JSON.stringify(row)).digest("hex")
}
