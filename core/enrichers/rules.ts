// The rules enricher: each stored act's LegalRuleML companion, by a model, on the akn enricher's
// own rails — the interpretation half of the decided architecture (the act and its companion
// travel together: every rule's LegalSource anchors an eId of its own act, every modality is
// LegalRuleML's own term, and the gate checks exactly that — services/rules, over the schema
// the service ships). Two attempts, each on a model lane (services/models/lanes.ts): the first on
// `rules`, one that fails goes back, with the gate's findings, to `rules-retry` — each lane on its
// first model whose key is set and whose account bills, a missing key moving the work to the next
// model, never failing a row. Both requests are deterministic; a companion that passed is stored
// (only then — an ungated rule reading is never served); a twice-failed one is rejected in the log
// and in ModelCall. In drain mode the run walks the whole queue past every act it is done with
// (services/models/attempts.ts), so no act at its head holds the rest back. The acts themselves are
// never touched.
//
//   bun --env-file=secrets/pipeline.development.env enrichers/rules.ts ar/2315 [ar/7185 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/rules.ts --dry
import db from "../services/database"
import { request, xmlOf, type ActMeta } from "../services/rules/convert"
import { judge } from "../services/rules"
import models from "../services/models"
import { expressionOrNull } from "../services/lake"
import { withXml, xmlOfText } from "../services/lake/source"
import { settle, type Attempts } from "../services/models/attempts"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Language } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.RULES_BATCH ?? 20)
const CONCURRENCY = Number(process.env.RULES_CONCURRENCY ?? 4)
const DRY = process.argv.includes("--dry")

export interface Outcome {
    converted: number
    rejected: number
    submitted: number // sent to a Batch API now
    called: number // answered by a call now (and judged in the same pass)
    waiting: number
    blocked: number // no model of the attempt's lane can be called: waiting for a key
    open: number // a dry run: would be sent
    candidates: number
}

interface Act {
    language: string
    number: string
    position: number
    xml: string
    Entry: { type: string; textNumber: string | null; date: Date | null; title: string | null }
    Issue: { date: Date | null }
}

const subject = (act: Act): string => `${act.language}/${act.number}#${act.position}`

function metaOf(act: Act): ActMeta {
    const iso = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null)
    return {
        language: act.language,
        issue: act.number,
        position: act.position,
        type: act.Entry.type,
        textNumber: act.Entry.textNumber,
        title: act.Entry.title,
        date: iso(act.Entry.date),
        issueDate: iso(act.Issue.date),
    }
}

const ATTEMPTS: Attempts<Act, { xml: string; check: ReturnType<typeof judge>["check"] }> = {
    lanes: ["rules", "rules-retry"],
    build: (act, model, findings) => request(model, subject(act), metaOf(act), act.xml, findings),
    judge(act, answer) {
        const xml = xmlOf(answer.text)
        const verdict = judge(act.xml, xml)
        return verdict.ok
            ? { ok: true, value: { xml: xml!, check: verdict.check } }
            : { ok: false, findings: (verdict.check.sources === 0 ? "no LegalSources: " : "") + verdict.findings }
    },
}

// One pass over some acts: judge what the cache holds, send what it does not, store what passed.
export async function convertCandidates(acts: Act[], write = true): Promise<Outcome> {
    const outcome: Outcome = { converted: 0, rejected: 0, submitted: 0, called: 0, waiting: 0, blocked: 0, open: 0, candidates: acts.length }
    await models.poll({ purpose: "rules" })

    const settlement = await settle(models, acts, ATTEMPTS, { write, concurrency: CONCURRENCY })
    outcome.submitted = settlement.submitted
    outcome.called = settlement.called
    for (const reason of settlement.blocked) console.log(`rules: ${reason}; those acts wait (nothing sent, nothing paid)`)
    const passed = settlement.rows.flatMap((item) => (item.state === "passed" ? [item] : []))
    outcome.converted = passed.length
    for (const item of settlement.rows) {
        if (item.state === "rejected") outcome.rejected++
        if (item.state === "waiting") outcome.waiting++
        if (item.state === "blocked") outcome.blocked++
        if (item.state === "open") outcome.open++
    }

    if (write && passed.length) {
        // The queue holds only acts without a companion (RuleDocument: none), so these are all
        // creates — never overwriting another source's row. The gate's numbers ride the row.
        await db.ruleDocument.createMany({
            data: passed.map(({ row: act, value, model }) => {
                const check = value.check
                return {
                    language: act.language,
                    number: act.number,
                    position: act.position,
                    expression: expressionOrNull(act.xml),
                    xml: value.xml,
                    valid: check.valid,
                    schemaError: check.schemaError,
                    grounded: check.grounded,
                    confined: check.confined,
                    obligations: check.obligations,
                    permissions: check.permissions,
                    prohibitions: check.prohibitions,
                    rules: check.rules,
                    source: model,
                }
            }),
            skipDuplicates: true,
        })
    }
    // A rejection is terminal for a month: the marker keeps the queue moving (the row comes back
    // when it expires, so a gate or model that improves is tried again).
    const rejectedRows = settlement.rows.flatMap((item) => (item.state === "rejected" ? [item.row] : []))
    if (write && rejectedRows.length)
        await db.text.updateMany({
            where: { OR: rejectedRows.map((row) => ({ language: row.language, number: row.number, position: row.position })) },
            data: { rulesRejectedAt: new Date() },
        })
    return outcome
}

function log(label: string, outcome: Outcome, ms: number): void {
    console.log(
        `rules: ${label}: ${outcome.converted} converted, ${outcome.rejected} rejected, ${outcome.submitted} submitted, ` +
            `${outcome.called} called, ${outcome.waiting} awaiting a batch, ${outcome.blocked} blocked, of ${outcome.candidates} candidate(s)${DRY ? ` (dry run: ${outcome.open} would be sent; nothing sent or stored)` : ""}; ${ms} ms`,
    )
}

// The queue, a window at a time: `skip` counts the acts at its head this run is done with (a
// converted act leaves the queue, so it does not count; nor does a rejected one, marked for a
// month). The order is fully determined.
let skip = 0

// A rejection is terminal for a month, then retried (a better model or gate gets another chance).
const RECYCLE_MS = Number(process.env.RULES_RECYCLE_DAYS ?? 30) * 24 * 3_600_000
const rejected = (): Prisma.TextWhereInput => ({
    OR: [{ rulesRejectedAt: null }, { rulesRejectedAt: { lt: new Date(Date.now() - RECYCLE_MS) } }],
})

const select = async (): Promise<Act[]> =>
    withXml(
        await db.text.findMany({
            where: { Manifestation: { isNot: null }, Rules: null, AND: [rejected()] },
            select: {
                language: true,
                number: true,
                position: true,
                Entry: { select: { type: true, textNumber: true, date: true, title: true } },
                Issue: { select: { date: true } },
                Manifestation: { select: { key: true, updatedAt: true } },
            },
            orderBy: [{ priority: "desc" }, { Issue: { priority: "desc" } }, { Manifestation: { updatedAt: "desc" } }, { language: "asc" }, { number: "asc" }, { position: "asc" }],
            skip,
            take: BATCH,
        }),
    ) as Promise<Act[]>

export async function convertIssue(language: Language, number: string): Promise<void> {
    const acts = (await withXml(
        await db.text.findMany({
            where: { language, number, Manifestation: { isNot: null }, Rules: null },
            select: {
                language: true,
                number: true,
                position: true,
                Entry: { select: { type: true, textNumber: true, date: true, title: true } },
                Issue: { select: { date: true } },
                Manifestation: { select: { key: true, updatedAt: true } },
            },
        }),
    )) as Act[]
    const started = Date.now()
    log(`${language}/${number}`, await convertCandidates(acts, !DRY), Date.now() - started)
}

async function batch(): Promise<number> {
    const acts = await select()
    if (!acts.length) return 0
    try {
        const started = Date.now()
        const outcome = await convertCandidates(acts, !DRY)
        log("batch", outcome, Date.now() - started)
        skip += DRY ? acts.length : acts.length - outcome.converted - outcome.rejected
        return acts.length
    } catch (error) {
        if (!(error instanceof Stop)) throw error
        console.log(`rules: ${(error as Error).message}`)
        return 0
    }
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await convertIssue(language, number)
    else {
        if (!DRY) await backfill()
        await runStage("RULES", batch)
    }
    await db.$disconnect()
}

// The expand bridge: companions stored before the expression column existed get it from their
// act's own XML. Free and idempotent; the queue never revisits a stored companion.
async function backfill(): Promise<void> {
    const rows = await db.ruleDocument.findMany({
        where: { expression: null },
        select: { language: true, number: true, position: true },
    })
    let filled = 0
    for (const row of rows) {
        const xml = await xmlOfText(row.language, row.number, row.position)
        const expression = xml ? expressionOrNull(xml) : null
        if (!expression) continue
        await db.ruleDocument.update({
            where: { language_number_position: { language: row.language, number: row.number, position: row.position } },
            data: { expression },
        })
        filled++
    }
    if (rows.length) console.log(`rules: expressions backfilled ${filled}/${rows.length}`)
}
