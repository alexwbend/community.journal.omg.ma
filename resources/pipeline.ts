import express from "express"
import database from "../services/database"
import { handler } from "./jsonapi"

// The pipeline's coverage tracker: the corpus at a glance — how far every stage's queue has
// drained, and how much awaits the next (issues inspected, read, indexed; entries extracted or
// still awaiting their text; conversions through acts, citation edges and companions; the flags
// and the paid calls). Throwaway by intent: a leaf-path document (every number keyed by its own
// path — the screen renders whatever this hands over), not part of the api's JSON:API contract
// (deliberately out of the openapi); retire it when the corpus' dashboards grow a real design.
const router = express.Router()

interface Stage {
    [key: string]: number
}

router.get(
    "/",
    handler(async (_request, response) => {
        // Issues by inspection, reading and index state — each stage's own queue markers.
        const [issues, inspected, readByState, indexByState, pages, entry, entryWithText] = await Promise.all([
            database.issue.count(),
            database.issue.count({ where: { inspectionState: "ok" } }),
            database.issue.groupBy({ by: ["readingState"], _count: { _all: true } }),
            database.issue.groupBy({ by: ["indexState"], _count: { _all: true } }),
            database.page.count(),
            database.entry.count(),
            database.entry.count({ where: { Text: { isNot: null } } }),
        ])

        const states = (rows: ({ readingState: string | null } | { indexState: string | null })[], key: string): Stage =>
            Object.fromEntries(
                rows.map((row) => [row[key as keyof typeof row] ?? "unset", (row as unknown as { _count: { _all: number } })._count._all]),
            )

        // The text states; what still awaits the conversion chain downstream.
        const [textStates, located, awaitingBody, awaitingAct, actsBySource, edges, edgesResolved, rules, awaitingRules, flagsOpen, calls, spent] = await Promise.all([
            database.text.groupBy({ by: ["state"], _count: { _all: true } }),
            database.text.count({ where: { pdfStart: { not: null } } }),
            database.text.count({ where: { state: "pending", pdfStart: { not: null } } }),
            database.text.count({ where: { state: "ok", chars: { not: null }, AknDocument: null } }),
            database.aknDocument.groupBy({ by: ["source"], _count: { _all: true } }),
            database.ref.count(),
            database.ref.count({ where: { resolvedLanguage: { not: null } } }),
            database.ruleDocument.count(),
            database.aknDocument.count({ where: { Rules: null } }),
            database.flag.count({ where: { state: "open" } }),
            database.modelCall.count(),
            database.modelCall.aggregate({ _sum: { costUsd: true } }),
        ])

        response.type("application/json; charset=utf-8").send(
            JSON.stringify({
                issues: {
                    total: issues,
                    inspected,
                    read: states(readByState as never, "readingState"),
                    indexed: states(indexByState as never, "indexState"),
                },
                pages: { total: pages },
                entries: { total: entry, withText: entryWithText, awaitingText: entry - entryWithText },
                texts: { located, awaitingExtraction: located, states: Object.fromEntries(textStates.map((row) => [row.state, row._count._all])) },
                acts: {
                    stored: Object.fromEntries(actsBySource.map((row) => [row.source, row._count._all])),
                    total: actsBySource.reduce((sum, row) => sum + row._count._all, 0),
                    awaitingConversion: awaitingAct,
                },
                refs: { edges, resolved: edgesResolved },
                rules: { companions: rules, awaitingCompanion: awaitingRules },
                flags: { open: flagsOpen },
                models: { calls, spentUsd: Number(spent._sum.costUsd ?? 0) },
            }),
        )
    }),
)

export default router
