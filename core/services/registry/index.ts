// The registry's rows (schema.prisma, SourceDocument), computed from the source rows: one
// function per source model, each picking that model's own fields around the vocabulary's
// classification (services/akn/classify.ts), then one identification that mints the Work and
// Expression IRIs only when all their parts are known (services/akn/vocabulary.ts).
//
// Pure: the collector (enrichers/registry.ts) reads the source tables and writes the registry;
// nothing here touches the database, storage or network. R2 keys that only a module touching the
// database knows how to compute (regulators, parliament) come in as arguments.
import { createHash } from "node:crypto"
import { type Classification, ofAdala, ofBill, ofDecision, ofEdition, ofEntry, ofParliament, ofProcurement, ofRegulator } from "../akn/classify"
import { type Language, LANGUAGES, NAMES, type Name, expressionIri, workIri } from "../akn/vocabulary"
import { workNumberOf } from "../parliament/parse"
import { key as issueKey } from "../../sources/sgg.gov.ma/editions"
import { key as billKey } from "../../sources/sgg.gov.ma/legislation"
import { key as decisionKey, page as decisionPage } from "../../sources/courconstitutionnelle.ma/site"
import { key as procurementKey } from "../../sources/marchespublics.gov.ma/documents"
import { fileUrl as adalaUrl, key as adalaKey } from "../../sources/adala.justice.gov.ma/site"

export const KINDS = ["issue", "entry", "bill", "version", "decision", "regulator", "procurement", "adala"] as const
export type Kind = (typeof KINDS)[number]

export type Status = "identified" | "identity-pending" | "type-unknown"

// What the identity waits for. `numbering`: the source's numbering of such documents is not
// established yet (committee reports, debates records). `work`: the document is an expression
// of a work another source holds, and the work hub (services/hub) resolves which: adala's
// consolidated texts, and the national acts the regulator and procurement portals repost.
export type Missing = "date" | "number" | "numbering" | "work"

export interface Registered {
    kind: Kind
    key: string
    source: string
    type: string | null
    name: string | null
    actor: string | null
    status: Status
    pending: string | null
    work: string | null
    expression: string | null
    language: string | null
    date: Date | null
    version: Date | null
    number: string | null
    title: string | null
    url: string | null
    file: string | null
    seenAt: Date | null
    hash: string
}

// What a source function knows of its row; identify() turns it into a registry row.
interface Facts {
    kind: Kind
    key: string
    source: string
    classification: Classification | null
    language: Language | null
    date: Date | null // the document's own, for the Work IRI
    version: Date | null // the expression's
    number: string | null
    title: string | null
    url: string | null
    file: string | null
    seenAt: Date | null
    missing?: Missing[] // known gaps beyond date and number
}

// Names whose documents are unique by date alone, so `nn` (AKN-NC 4.5) identifies them: one
// Conseil de gouvernement order of business per meeting day.
const UNNUMBERED: ReadonlySet<Name> = new Set(["ordre-du-jour"])

const day = (date: Date): string => date.toISOString().slice(0, 10)

function isLanguage(value: string): value is Language {
    return value in LANGUAGES
}

export function identify(facts: Facts): Registered {
    const c = facts.classification
    const missing = new Set<Missing>(facts.missing ?? [])
    if (c) {
        if (!facts.date) missing.add("date")
        // A number is only missing where the numbering is known: `numbering` says more.
        if (!facts.number && !UNNUMBERED.has(c.name) && !missing.has("numbering")) missing.add("number")
        if (!facts.language) missing.add("work")
    }
    const identified = c !== null && missing.size === 0
    const work = identified ? workIri({ country: "ma", type: c.type, name: c.name, actor: c.actor, date: day(facts.date!), number: facts.number }) : null
    const expression = work ? expressionIri(work, facts.language!, facts.version ? day(facts.version) : undefined) : null
    const row: Omit<Registered, "hash"> = {
        kind: facts.kind,
        key: facts.key,
        source: facts.source,
        type: c?.type ?? null,
        name: c?.name ?? null,
        actor: c?.actor ?? null,
        status: !c ? "type-unknown" : identified ? "identified" : "identity-pending",
        pending: c && !identified ? [...missing].sort().join(",") : null,
        work,
        expression,
        language: facts.language,
        date: facts.date,
        version: facts.version,
        number: facts.number,
        title: facts.title,
        url: facts.url,
        file: facts.file,
        seenAt: facts.seenAt,
    }
    return { ...row, hash: hashOf(row) }
}

// Of every column but the hash; dates as ISO strings, so a re-read row hashes the same.
export function hashOf(row: Omit<Registered, "hash">): string {
    const values = Object.keys(row)
        .sort()
        .map((column) => {
            const value = (row as Record<string, unknown>)[column]
            return value instanceof Date ? value.toISOString() : (value ?? null)
        })
    return createHash("sha256").update(JSON.stringify(values)).digest("hex")
}

// A document's own number as its title gives it: what follows the first "رقم" or "n°".
export function numberFromTitle(title: string | null): string | null {
    const match = title?.match(/(?:رقم|\bn[°º]|\bno\.)\s*([0-9][0-9A-Za-z؀-ۿ./\-]*)/i)
    return match?.[1]?.replace(/[./\-]+$/, "") ?? null
}

// ── sgg.gov.ma ────────────────────────────────────────────────────────────────────────────────

const SGG = "https://www.sgg.gov.ma"

export function ofIssueRow(issue: { language: string; number: string; date: Date; url: string; seenAt: Date }): Registered {
    const edition = ofEdition(issue.language)
    return identify({
        kind: "issue",
        key: `${issue.language}/${issue.number}`,
        source: "sgg.gov.ma",
        classification: edition,
        language: edition?.language ?? null,
        // The gazette's own date and number: an issue is always identified.
        date: issue.date,
        version: issue.date,
        number: issue.number,
        title: null,
        url: new URL(issue.url, SGG).toString(),
        file: edition ? issueKey(issue.language as Parameters<typeof issueKey>[0], issue.number) : null,
        seenAt: issue.seenAt,
    })
}

// An index entry: the text's own date and number make its Work — so the French edition's entry
// for a text mints the same Work IRI as the Arabic one, and differs by its expression.
export function ofEntryRow(entry: {
    language: string
    number: string
    position: number
    type: string
    textNumber: string | null
    date: Date | null
    title: string | null
    Issue: { date: Date; url: string; seenAt: Date }
}): Registered {
    const edition = ofEdition(entry.language)
    return identify({
        kind: "entry",
        key: `${entry.language}/${entry.number}/${entry.position}`,
        source: "sgg.gov.ma",
        classification: ofEntry(entry.type, entry.title),
        language: edition?.language ?? null,
        date: entry.date,
        version: entry.Issue.date,
        number: entry.textNumber,
        title: entry.title,
        url: new URL(entry.Issue.url, SGG).toString(),
        file: edition ? issueKey(entry.language as Parameters<typeof issueKey>[0], entry.number) : null,
        seenAt: entry.Issue.seenAt,
    })
}

// A bill-tracking document. A draft's number is in its title ("مشروع قانون رقم 03.23"); its date
// is the council that examined it, when the listing gives one. An order of business is the
// meeting's: its date is the meeting day.
export function ofBillRow(bill: {
    kind: string
    path: string
    url: string
    title: string
    governmentCouncilAt: Date | null
    ministerialCouncilAt: Date | null
    seenAt: Date
}): Registered {
    const date = bill.governmentCouncilAt ?? bill.ministerialCouncilAt
    return identify({
        kind: "bill",
        key: `${bill.kind}${bill.path}`,
        source: "sgg.gov.ma",
        classification: ofBill(bill.kind, bill.title),
        language: "ar",
        date: bill.kind === "impact" ? null : date,
        version: date,
        number: bill.kind === "council" ? null : workNumberOf(bill.title),
        title: bill.title,
        url: bill.url,
        file: ["parliament", "government", "impact", "council"].includes(bill.kind) ? billKey(bill.kind as Parameters<typeof billKey>[0], bill.path) : null,
        seenAt: bill.seenAt,
    })
}

// ── the parliament sites ─────────────────────────────────────────────────────────────────────

// A version of a parliamentary work. A bill's versions are expressions of one work, dated by the
// work's first dated version (its tabling); each version is its own expression. Committee
// reports and debates records are documents of their own, whose numbering is not established.
export function ofVersionRow(
    version: { source: string; number: string; position: number; kind: string | null; label: string | null; date: Date | null; url: string; seenAt: Date },
    work: { kind: string; title: string; firstDate: Date | null },
    file: string | null,
): Registered {
    const classification = ofParliament(version.source, work.kind, version.kind)
    const own = classification && classification.type !== "bill"
    return identify({
        kind: "version",
        key: `${version.source}/${version.number}/${version.position}`,
        source: version.source,
        classification,
        language: "ar",
        date: own ? version.date : work.firstDate,
        version: version.date,
        number: own ? null : version.number,
        title: version.label ? `${work.title} — ${version.label}` : work.title,
        url: version.url,
        file,
        seenAt: version.seenAt,
        missing: own ? ["numbering"] : [],
    })
}

// ── courconstitutionnelle.ma ─────────────────────────────────────────────────────────────────

export function ofDecisionRow(decision: { sourceId: number; instance: number; specialty: number; number: string; date: Date; seenAt: Date }): Registered {
    return identify({
        kind: "decision",
        key: String(decision.sourceId),
        source: "courconstitutionnelle.ma",
        classification: ofDecision(decision.instance, decision.specialty),
        language: "ar",
        date: decision.date,
        version: decision.date,
        number: decision.number,
        title: null,
        url: decisionPage(decision.sourceId),
        file: decisionKey(decision.sourceId),
        seenAt: decision.seenAt,
    })
}

// ── regulator portals ────────────────────────────────────────────────────────────────────────

// A national act a portal reposts (a law, a decree, an arrêté: typed act, numbered nationally, no
// actor) is an expression of the gazette's work, not a work of its own: the portal's date is when
// it listed the file, not the act's, so a Work IRI minted from it would be a guess. Like adala's,
// such a row waits for its work — the work hub (services/hub) meets it with the gazette's act —
// and keeps the portal's date as its version.
export function isRepost(classification: Classification | null): boolean {
    return classification?.type === "act" && !classification.actor
}

// The portals' listing pages are the French ones (/fr/…): the documents are French.
export function ofRegulatorRow(
    document: { portal: string; id: string; title: string; section: string | null; date: Date | null; url: string; seenAt: Date },
    file: string | null,
): Registered {
    const classification = ofRegulator(document.portal, document.section, document.title)
    const repost = isRepost(classification)
    return identify({
        kind: "regulator",
        key: `${document.portal}${document.id.startsWith("/") ? "" : "/"}${document.id}`,
        source: document.portal,
        classification,
        language: "fr",
        date: repost ? null : document.date,
        version: document.date,
        number: numberFromTitle(document.title),
        title: document.title,
        url: document.url,
        file,
        seenAt: document.seenAt,
        missing: repost ? ["work"] : [],
    })
}

// ── marchespublics.gov.ma ────────────────────────────────────────────────────────────────────

// The portal gives no dates: a reposted decree's work waits for its date (or for the work hub to
// meet it with the gazette's act); a cahier des charges has no number of its own.
export function ofProcurementRow(document: { name: string; language: string; section: string; title: string; url: string; seenAt: Date }): Registered {
    const classification = ofProcurement(document.section, document.title)
    return identify({
        kind: "procurement",
        key: `${document.name}/${document.language}`,
        source: "marchespublics.gov.ma",
        classification,
        language: isLanguage(document.language) ? document.language : null,
        date: null,
        version: null,
        number: numberFromTitle(document.title),
        title: document.title,
        url: document.url,
        file: procurementKey(document.name),
        seenAt: document.seenAt,
        missing: isRepost(classification) ? ["work"] : [],
    })
}

// ── adala.justice.gov.ma ─────────────────────────────────────────────────────────────────────

// A consolidated version is an expression of the gazette act's work. The act's own date lives
// only in words in the citation, so the work waits for the hub to meet it with the gazette's.
export function ofAdalaRow(text: {
    path: string
    name: string | null
    language: string
    lawNumber: string | null
    lawType: string | null
    date: Date | null
    uploadedAt: Date | null
    seenAt: Date
}): Registered {
    const language = text.language.toLowerCase()
    return identify({
        kind: "adala",
        key: text.path,
        source: "adala.justice.gov.ma",
        classification: ofAdala(text.lawType, text.name),
        language: isLanguage(language) ? language : null,
        date: null,
        version: text.uploadedAt ?? text.date,
        number: text.lawNumber?.trim() || null,
        title: text.name,
        url: adalaUrl(text.path),
        file: adalaKey(text.path),
        seenAt: text.seenAt,
        missing: ["work"],
    })
}

// The declared labels of a row's name, for the api and the UI.
export function labelsOf(name: string | null) {
    return name && name in NAMES ? NAMES[name as Name] : null
}
