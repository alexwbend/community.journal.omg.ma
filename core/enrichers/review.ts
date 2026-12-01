// The review stage: the backoffice's decision queue made short — it applies what a person
// decided about a flag (FlagDecision, written by the api on POST) to the flag itself, then
// drops the order. This is how a person outlasts the pipeline: core stays the only writer of
// the corpus, while dismissal and re-opening are heard. Dismissed flags stay dismissed across
// the stages' runs (services/flags record); a resolved one that a stage detects again
// re-opens; a dismissed one that a person re-opens is open again.
//
// Picks decisions as they came in, oldest first, and applies each to its flag in one
// transaction: `dismiss` orders it dismissed (with the note and the account), `reopen` clears
// the dismissal and opens it (a person outranks a stage's resolution). The order is then
// deleted; two orders for the same flag coalesce by applying both, in order. A flag deleted
// before its order is picked up takes the order with it (the relation cascades).
//
// Its run mode comes from REVIEW_ONCE (see services/stage); in the pipeline it drains every
// 15 minutes with the rest of enrichment:
//
//   bun --env-file=secrets/pipeline.development.env enrichers/review.ts
import db from "../services/database"
import { runStage } from "../services/stage"

const BATCH = Number(process.env.REVIEW_BATCH ?? 100)

async function batch(): Promise<number> {
    const decisions = await db.flagDecision.findMany({
        orderBy: { createdAt: "asc" },
        take: BATCH,
        select: { id: true, language: true, number: true, position: true, subject: true, code: true, action: true, note: true, by: true },
    })
    if (!decisions.length) return 0
    await db.$transaction(async (tx) => {
        for (const decision of decisions) {
            const key = [decision.language, decision.number, decision.position, decision.subject, decision.code] as const
            const apply =
                decision.action === "dismiss"
                    ? tx.$executeRawUnsafe(
                          `UPDATE "Flag" SET state = 'dismissed', "dismissedAt" = now(), "dismissedBy" = $6,
                                  "dismissalNote" = $7, "resolvedAt" = NULL, "updatedAt" = now()
                          WHERE (language, number, position, subject, code) = ($1, $2, $3::int, $4, $5)`,
                          decision.language, decision.number, decision.position, decision.subject, decision.code,
                          decision.by, decision.note,
                      )
                    : decision.action === "reopen"
                      ? tx.$executeRawUnsafe(
                            `UPDATE "Flag" SET state = 'open', "dismissedAt" = NULL, "dismissedBy" = NULL, "dismissalNote" = NULL,
                                    "resolvedAt" = NULL, "updatedAt" = now()
                            WHERE (language, number, position, subject, code) = ($1, $2, $3::int, $4, $5)`,
                            decision.language, decision.number, decision.position, decision.subject, decision.code,
                        )
                      : Promise.resolve(0) // an order the api should not have written: dropped below
            await apply
        }
        await tx.$executeRawUnsafe(
            `DELETE FROM "FlagDecision" WHERE id = ANY($1::text[])`,
            decisions.map((decision) => decision.id),
        )
        for (const decision of decisions) {
            console.log(
                `review: ${decision.subject} ${decision.language}/${decision.number}#${decision.position} ${decision.code}: ` +
                    `${decision.action}${decision.by ? ` (${decision.by})` : ""}${decision.note ? `: ${decision.note}` : ""}`,
            )
        }
    })
    return decisions.length
}

if (import.meta.main) {
    await runStage("REVIEW", batch)
    await db.$disconnect()
}
