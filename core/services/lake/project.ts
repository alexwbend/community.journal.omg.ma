// Projects stored Akoma Ntoso acts into the lake's FRBR spine (AknWork → AknExpression →
// AknManifestation). The identity comes from the document itself (services/lake), never from
// the source row: a text's (language, number, position) is the Bulletin officiel's key, not a
// legal identity.
//
// Idempotent: a manifestation whose bytes, verdict, producer and registry expression are
// already projected is not written again. The registry's expression for the same source record
// is kept beside the document's own (`registryExpression`): when the two disagree, both stay,
// for review.
//
// `store` is how the artifact reaches R2: the caller saves the bytes at the manifestation's key
// and returns it, or returns null while the object is not stored (the enricher that just paid
// for a conversion writes the spine only; the lake sweep stores it). A failure to store never
// loses a conversion: the act row is already in the database, and the sweep retries.
import db from "../database"
import { type ActIdentity, hashOf, identityOf } from "."

export interface Act {
    language: string
    number: string
    position: number
    xml: string
    valid: boolean
    schemaError: string | null
    fidelity: string | number | null // a Prisma Decimal is passed as its string
    precision: string | number | null
    source: string
    seededAt: Date | null
}

export interface Options {
    write?: boolean // false: compute and report, write nothing (a dry run)
    store?: (identity: ActIdentity, xml: string) => Promise<string | null> // the R2 key, once stored
}

export interface Outcome {
    acts: number
    projected: number // acts whose spine rows were written (or would be, in a dry run)
    unchanged: number
    invalid: number // acts that do not declare an identity the vocabulary accepts
}

const same = (existing: { hash: string | null; valid: boolean | null; schemaError: string | null; fidelity: unknown; precision: unknown; source: string | null; seededAt: Date | null; registryExpression: string | null }, act: Act, hash: string, registryExpression: string | null): boolean =>
    existing.hash === hash &&
    existing.valid === act.valid &&
    existing.schemaError === act.schemaError &&
    (existing.fidelity as { toString(): string } | null)?.toString() === (act.fidelity === null ? null : String(act.fidelity)) &&
    (existing.precision as { toString(): string } | null)?.toString() === (act.precision === null ? null : String(act.precision)) &&
    existing.source === act.source &&
    existing.seededAt?.getTime() === act.seededAt?.getTime() &&
    existing.registryExpression === registryExpression

export async function project(acts: Act[], options: Options = {}): Promise<Outcome> {
    const write = options.write ?? true
    const outcome: Outcome = { acts: acts.length, projected: 0, unchanged: 0, invalid: 0 }
    if (!acts.length) return outcome

    // The registry's expression for the same source record, when it minted one.
    const registry = new Map<string, string>()
    const rows = await db.sourceDocument.findMany({
        where: { kind: "entry", key: { in: acts.map((act) => `${act.language}/${act.number}/${act.position}`) } },
        select: { key: true, expression: true },
    })
    for (const row of rows) if (row.expression) registry.set(row.key, row.expression)

    // The source texts' current lake link: the provenance Text.Manifestation carries, so a text
    // resolves to its artifact without the legacy row.
    const triples = acts.map((act) => ({ language: act.language, number: act.number, position: act.position }))
    const linked = new Map(
        (
            await db.text.findMany({
                where: { OR: triples },
                select: { language: true, number: true, position: true, manifestationExpression: true, manifestationFormat: true },
            })
        ).map((row) => [`${row.language}/${row.number}/${row.position}`, `${row.manifestationExpression ?? ""}\u0000${row.manifestationFormat ?? ""}`]),
    )

    for (const act of acts) {
        const source = `${act.language}/${act.number}#${act.position}`
        let identity: ActIdentity
        try {
            identity = identityOf(act.xml)
        } catch (error) {
            outcome.invalid++
            console.log(`lake: ${source}: ${(error as Error).message}`)
            continue
        }

        const hash = hashOf(act.xml)
        const registryExpression = registry.get(`${act.language}/${act.number}/${act.position}`) ?? null
        // The text's provenance link to its artifact, written once: it is what lets a reader
        // resolve the Bulletin officiel triple to its artifact. Written only
        // after the manifestation exists (the FK), and only when it changed.
        const triple = `${act.language}/${act.number}/${act.position}`
        const link = `${identity.expression}\u0000akn`
        const linkText = async () => {
            if (!write || linked.get(triple) === link) return
            await db.text.updateMany({
                where: { language: act.language, number: act.number, position: act.position },
                data: { manifestationExpression: identity.expression, manifestationFormat: "akn" },
            })
            linked.set(triple, link)
        }
        const existing = await db.aknManifestation.findUnique({
            where: { expression_format: { expression: identity.expression, format: "akn" } },
        })
        const unchanged = existing !== null && same(existing, act, hash, registryExpression)
        // An unchanged row with its object already stored is done; one without a key still
        // needs the store (the first backfill), so it falls through.
        if (unchanged && existing && (existing.key !== null || !options.store)) {
            await linkText()
            outcome.unchanged++
            continue
        }

        const key = options.store ? await options.store(identity, act.xml) : null
        if (unchanged && key === null) {
            await linkText()
            outcome.unchanged++
            continue
        }

        outcome.projected++
        if (!write) continue

        // Three idempotent upserts, in order, without an interactive transaction: a link that
        // cannot hand out a transaction in time aborts the whole sweep, and a partial projection
        // is harmless because the next sweep compares by hash and completes it.
        await db.aknWork.upsert({ where: { iri: identity.work }, create: { iri: identity.work }, update: {} })
        await db.aknExpression.upsert({
            where: { iri: identity.expression },
            create: { iri: identity.expression, work: identity.work },
            update: { work: identity.work },
        })
        await db.aknManifestation.upsert({
            where: { expression_format: { expression: identity.expression, format: "akn" } },
            create: {
                expression: identity.expression,
                format: "akn",
                key: key ?? existing?.key ?? null,
                hash,
                valid: act.valid,
                schemaError: act.schemaError,
                fidelity: act.fidelity,
                precision: act.precision,
                source: act.source,
                seededAt: act.seededAt,
                registryExpression,
            },
            update: {
                key: key ?? existing?.key ?? null,
                hash,
                valid: act.valid,
                schemaError: act.schemaError,
                fidelity: act.fidelity,
                precision: act.precision,
                source: act.source,
                seededAt: act.seededAt,
                registryExpression,
            },
        })
        await linkText()
    }

    return outcome
}
