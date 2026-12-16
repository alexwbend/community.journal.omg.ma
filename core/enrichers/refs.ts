// The refs enricher: the citation graph of the corpus, free — every stored act's <ref> elements
// read out of its document (services/akn/refs), each edge resolved against the corpus' own acts
// when the FRBR work it cites is one of ours: doctype and number agree, and exactly one act of
// the corpus answers. The table is this pass' own (never another source's to touch): an act's
// rows are replaced only when the re-read changed them, so re-runs write nothing and drain ends.
//
// One call sweeps the whole corpus: turning a few hundred acts is a second's parsing, and the
// sweep shape is what keeps the queue honest after restarts — every act compared every run,
// changed ones rewritten. (When the corpus makes whole-table sweeps cost more than the tick
// affords, the sweep narrows by updatedAt — a decision for then, not now.)
//
//   bun --env-file=secrets/pipeline.development.env enrichers/refs.ts [ar/2315 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/refs.ts --dry
import db from "../services/database"
import type { Prisma, TransactionClient } from "../services/database/client/client"
import { parseReferences, parseSelf, type Reference } from "../services/akn/refs"
import { expressionOrNull } from "../services/lake"
import { withXml } from "../services/lake/source"
import { runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Language } from "../sources/sgg.gov.ma/editions"

interface Act {
    language: string
    number: string
    position: number
    xml: string
}

interface Outcome {
    acts: number
    edges: number
    resolved: number
    written: number // acts whose rows the sweep replaced
    unchanged: number
}

const empty = (): Outcome => ({ acts: 0, edges: 0, resolved: 0, written: 0, unchanged: 0 })

// The edge as the table stores it — the reference plus the columns it resolved to. The
// naming-convention parse (Reference: doctype, number, date) lands in this table's own columns
// (targetDoctype, targetNumber, targetDate): the edge row never borrows the parse's names.
interface Edge {
    expression: string | null // the citing act's Expression IRI, when its document declares one
    href: string
    eId: string | null
    term: string | null
    targetDoctype: string | null
    targetNumber: string | null
    targetDate: string | null
    resolvedLanguage: string | null
    resolvedNumber: string | null
    resolvedPosition: number | null
}

const canonical = (edge: Edge): string =>
    JSON.stringify([edge.expression, edge.href, edge.eId, edge.term, edge.targetDoctype, edge.targetNumber, edge.targetDate, edge.resolvedLanguage, edge.resolvedNumber, edge.resolvedPosition])

// What the corpus' own work index keeps of an act: its FRBR identity and where it lives. A work
// that two acts claim is still addressable - an edge resolves only when exactly one answers.
interface Identity {
    language: string
    number: string
    position: number
    date: string | null
}

// An act whose XML was read and dropped: its references, kept until every act's identity is
// known (resolution needs the whole index).
interface Citing {
    language: string
    number: string
    position: number
    expression: string | null
    references: Reference[]
}

// A stored edge, as canonicalOf reads it.
interface StoredEdge {
    expression: string | null
    href: string
    eId: string | null
    term: string | null
    targetDoctype: string | null
    targetNumber: string | null
    targetDate: string | null
    resolvedLanguage: string | null
    resolvedNumber: string | null
    resolvedPosition: number | null
}

function resolve(reference: Reference, works: Map<string, Identity[]>, expression: string | null): Edge {
    const claim = works.get(`${reference.doctype}/${reference.number}`)
    const edge: Edge = {
        expression,
        href: reference.href,
        eId: reference.eId,
        term: reference.term,
        targetDoctype: reference.doctype,
        targetNumber: reference.number,
        targetDate: reference.date,
        resolvedLanguage: null,
        resolvedNumber: null,
        resolvedPosition: null,
    }
    if (!claim || claim.length === 0) return edge
    // A unique answer resolves; several collapse to a date match, else the edge stays named.
    const byDate = reference.date ? claim.filter((act) => act.date === reference.date) : []
    const answer = claim.length === 1 ? claim[0]! : byDate.length === 1 ? byDate[0]! : undefined
    if (answer) return { ...edge, resolvedLanguage: answer.language, resolvedNumber: answer.number, resolvedPosition: answer.position }
    return edge
}

// Acts read per page: one page of XML is in memory at a time, never the whole corpus.
const PAGE = Number(process.env.REFS_PAGE ?? 500)

async function sweep(write: boolean, where: Prisma.TextWhereInput = { Manifestation: { isNot: null } }): Promise<Outcome> {
    const outcome = empty()
    const works = new Map<string, Identity[]>()
    const citing: Citing[] = []
    const byAct = new Map<string, StoredEdge[]>()

    // Page by page, in a stable order (the text's own key): each page's XML is parsed and dropped,
    // the works index and the references kept are small.
    for (let skip = 0; ; skip += PAGE) {
        const rows = await db.text.findMany({
            where,
            select: { language: true, number: true, position: true, Manifestation: { select: { key: true } } },
            orderBy: [{ language: "asc" }, { number: "asc" }, { position: "asc" }],
            skip,
            take: PAGE,
        })
        if (!rows.length) break
        const acts = (await withXml(rows)) as Act[]
        for (const act of acts) {
            const self = parseSelf(act.xml)
            if (self?.doctype && self.number) {
                const key = `${self.doctype}/${self.number}`
                works.set(key, [...(works.get(key) ?? []), { language: act.language, number: act.number, position: act.position, date: self.date }])
            }
            citing.push({
                language: act.language,
                number: act.number,
                position: act.position,
                expression: expressionOrNull(act.xml),
                references: parseReferences(act.xml),
            })
        }
        // The stored edges of this page's acts: chunked, so one OR never holds thousands of branches.
        const keys = rows.map((row) => ({ language: row.language, number: row.number, position: row.position }))
        for (let at = 0; at < keys.length; at += 500) {
            const stored = await db.ref.findMany({ where: { OR: keys.slice(at, at + 500) } })
            for (const row of stored) {
                const key = `${row.language}\u0000${row.number}\u0000${row.position}`
                byAct.set(key, [...(byAct.get(key) ?? []), row])
            }
        }
        if (rows.length < PAGE) break
    }

    const writes: ((tx: TransactionClient) => unknown)[] = []
    for (const act of citing) {
        outcome.acts++
        const key = `${act.language}\u0000${act.number}\u0000${act.position}`
        const edges = act.references.map((reference) => resolve(reference, works, act.expression))
        outcome.edges += edges.length
        outcome.resolved += edges.filter((edge) => edge.resolvedLanguage !== null).length
        const before = (byAct.get(key) ?? []).map(canonicalOf).sort()
        const after = edges.map(canonical).sort()
        if (before.length === after.length && before.every((value, at) => value === after[at])) {
            outcome.unchanged++
            continue
        }
        if (!write) continue
        writes.push(async (tx) => {
            await tx.ref.deleteMany({ where: { language: act.language, number: act.number, position: act.position } })
            // Explicit columns, never a spread: the edge carries the work's own `number` and
            // `date` too (the naming convention's parse), and they are not the row's to set.
            await tx.ref.createMany({
                data: edges.map((edge) => ({
                    expression: edge.expression,
                    language: act.language,
                    number: act.number,
                    position: act.position,
                    href: edge.href,
                    eId: edge.eId,
                    term: edge.term,
                    targetDoctype: edge.targetDoctype,
                    targetNumber: edge.targetNumber,
                    targetDate: edge.targetDate,
                    resolvedLanguage: edge.resolvedLanguage,
                    resolvedNumber: edge.resolvedNumber,
                    resolvedPosition: edge.resolvedPosition,
                })),
            })
        })
        outcome.written++
    }
    // Bounded transactions: a corpus-wide write in one transaction would outgrow its timeout, and
    // each act's rows are independent (a re-run compares and rewrites only what differs).
    if (write)
        for (let at = 0; at < writes.length; at += 100)
            await db.$transaction(async (tx) => {
                for (const execute of writes.slice(at, at + 100)) await execute(tx)
            })
    return outcome
}

// A stored row as the comparison shape - the same fields the re-read reads out of the document.
function canonicalOf(row: StoredEdge): string {
    return JSON.stringify([row.expression, row.href, row.eId, row.term, row.targetDoctype, row.targetNumber, row.targetDate, row.resolvedLanguage, row.resolvedNumber, row.resolvedPosition])
}

function log(label: string, outcome: Outcome, ms: number): void {
    console.log(
        `refs: ${label}: ${outcome.acts} act(s), ${outcome.edges} reference(s), ${outcome.resolved} resolved ${DRY ? "(dry run: nothing written)" : ""}; ` +
            `acts rewritten ${outcome.written}, unchanged ${outcome.unchanged}; ${ms} ms`,
    )
}

const DRY = process.argv.includes("--dry")

async function sweepIssue(language: Language, number: string): Promise<void> {
    const started = Date.now()
    log(`${language}/${number}`, await sweep(!DRY, { language, number, Manifestation: { isNot: null } }), Date.now() - started)
}

async function batch(): Promise<number> {
    const started = Date.now()
    const outcome = await sweep(!DRY)
    log("sweep", outcome, Date.now() - started)
    return outcome.written
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await sweepIssue(language, number)
    else await runStage("REFS", batch)
    await db.$disconnect()
}
