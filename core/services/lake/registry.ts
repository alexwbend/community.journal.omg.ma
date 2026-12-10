// Projects the registry's minted identities into the FRBR spine: every identified source
// document's Work and Expression exist exactly once, whether or not an artifact has been
// converted yet (a Manifestation comes with conversion; the spine is the identity index).
//
// Idempotent: rows are inserted with ON CONFLICT DO NOTHING, in chunks small enough for
// Postgres' parameter limit. Nothing is ever deleted here: a source row that disappears takes
// its registry row, not the expression (the lake outlives its sources).
//
// The registry's expression and work are minted together (services/registry); one that is not
// under its work is counted, not inserted.
import db from "../database"

export interface Identity {
    work: string | null
    expression: string | null
}

export interface Projection {
    works: number
    expressions: number
    invalid: number
}

const CHUNK = 2000

function* chunks<T>(items: T[]): Generator<T[]> {
    for (let at = 0; at < items.length; at += CHUNK) yield items.slice(at, at + CHUNK)
}

export async function projectIdentities(rows: Iterable<Identity>): Promise<Projection> {
    const works = new Set<string>()
    const expressions = new Map<string, string>() // expression → work
    let invalid = 0
    for (const row of rows) {
        if (!row.work || !row.expression) continue
        if (!row.expression.startsWith(`${row.work}/`)) {
            invalid++
            continue
        }
        works.add(row.work)
        expressions.set(row.expression, row.work)
    }

    const projection: Projection = { works: 0, expressions: 0, invalid }
    for (const chunk of chunks([...works])) {
        projection.works += (await db.aknWork.createMany({ data: chunk.map((iri) => ({ iri })), skipDuplicates: true })).count
    }
    for (const chunk of chunks([...expressions])) {
        projection.expressions += (
            await db.aknExpression.createMany({ data: chunk.map(([iri, work]) => ({ iri, work })), skipDuplicates: true })
        ).count
    }
    return projection
}
