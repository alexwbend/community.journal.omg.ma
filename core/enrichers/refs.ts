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
import type { TransactionClient } from "../services/database/client/client"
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

// The corpus' own work index: FRBR identity to act, as each act's document names itself. A work
// that two acts claim is still addressable — an edge resolves only when exactly one answers.
function index(acts: Act[]): Map<string, Act[]> {
    const works = new Map<string, Act[]>()
    for (const act of acts) {
        const self = parseSelf(act.xml)
        if (!self?.doctype || !self.number) continue
        const key = `${self.doctype}/${self.number}`
        works.set(key, [...(works.get(key) ?? []), act])
    }
    return works
}

function resolve(reference: Reference, works: Map<string, Act[]>, expression: string | null): Edge {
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
    const byDate = reference.date ? claim.filter((act) => parseSelf(act.xml)?.date === reference.date) : []
    const answer = claim.length === 1 ? claim[0]! : byDate.length === 1 ? byDate[0]! : undefined
    if (answer) return { ...edge, resolvedLanguage: answer.language, resolvedNumber: answer.number, resolvedPosition: answer.position }
    return edge
}

async function sweep(rows: Act[], write: boolean): Promise<Outcome> {
    const outcome = empty()
    const works = index(rows)
    const wanted = new Map(rows.map((act) => [`${act.language}\u0000${act.number}\u0000${act.position}`, act]))
    const stored = await db.ref.findMany({
        where: { OR: rows.map((act) => ({ language: act.language, number: act.number, position: act.position })) },
    })
    const byAct = new Map<string, (typeof stored)[number][]>()
    for (const row of stored) {
        const key = `${row.language}\u0000${row.number}\u0000${row.position}`
        byAct.set(key, [...(byAct.get(key) ?? []), row])
    }
    const writes: ((tx: TransactionClient) => unknown)[] = []
    for (const act of rows) {
        outcome.acts++
        const key = `${act.language}\u0000${act.number}\u0000${act.position}`
        const expression = expressionOrNull(act.xml)
        const edges = parseReferences(act.xml).map((reference) => resolve(reference, works, expression))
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
    if (write && writes.length) await db.$transaction(async (tx) => { for (const execute of writes) await execute(tx) })
    return outcome
}

// A stored row as the comparison shape — the same fields the re-read reads out of the document.
function canonicalOf(row: { expression: string | null; href: string; eId: string | null; term: string | null; targetDoctype: string | null; targetNumber: string | null; targetDate: string | null; resolvedLanguage: string | null; resolvedNumber: string | null; resolvedPosition: number | null }): string {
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
    const rows = await db.text.findMany({
        where: { language, number, Manifestation: { isNot: null } },
        select: { language: true, number: true, position: true, Manifestation: { select: { key: true } } },
    })
    log(`${language}/${number}`, await sweep(await withXml(rows) as Act[], !DRY), Date.now() - started)
}

async function batch(): Promise<number> {
    const started = Date.now()
    const rows = await db.text.findMany({
        where: { Manifestation: { isNot: null } },
        select: { language: true, number: true, position: true, Manifestation: { select: { key: true } } },
        orderBy: [{ Manifestation: { updatedAt: "desc" } }, { language: "asc" }, { number: "asc" }, { position: "asc" }],
    })
    const acts = await withXml(rows) as Act[]
    const outcome = await sweep(acts, !DRY)
    log(`sweep (${acts.length} act(s))`, outcome, Date.now() - started)
    return outcome.written
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await sweepIssue(language, number)
    else await runStage("REFS", batch)
    await db.$disconnect()
}
