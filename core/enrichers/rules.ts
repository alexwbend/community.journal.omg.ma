// The rules enricher: each stored act's LegalRuleML companion, by a model, on the akn enricher's
// own rails — the interpretation half of the decided architecture (the act and its companion
// travel together: every rule's LegalSource anchors an eId of its own act, every modality is
// LegalRuleML's own term, and the gate checks exactly that — services/rules, over the schema
// the service ships). First attempt RULES_MODEL (GLM 5.3 Flash); one that fails goes back, with
// the gate's findings, to RULES_RETRY_MODEL (GLM 5.3). Two attempts, both deterministic
// requests; a companion that passed is stored (only then — an ungated rule reading is never
// served); a twice-failed one leaves the queue, rejected in the log and in ModelCall. The acts
// themselves are never touched.
//
//   bun --env-file=secrets/pipeline.development.env enrichers/rules.ts ar/2315 [ar/7185 …]
//   bun --env-file=secrets/pipeline.development.env enrichers/rules.ts --dry
import db from "../services/database"
import { request, xmlOf, type ActMeta } from "../services/rules/convert"
import { judge } from "../services/rules"
import models, { ModelError } from "../services/models"
import { Stop, runStage } from "../services/stage"
import { targets } from "../services/stage/targets"
import type { Language } from "../sources/sgg.gov.ma/editions"

const BATCH = Number(process.env.RULES_BATCH ?? 20)
const MODEL = process.env.RULES_MODEL ?? "z-ai/glm-5.3-flash"
const RETRY_MODEL = process.env.RULES_RETRY_MODEL ?? "z-ai/glm-5.3"
const CONCURRENCY = Number(process.env.RULES_CONCURRENCY ?? 4)
const DRY = process.argv.includes("--dry")

export interface Outcome {
    converted: number
    rejected: number
    submitted: number
    waiting: number
    candidates: number
}

const empty = (candidates: number): Outcome => ({ converted: 0, rejected: 0, submitted: 0, waiting: 0, candidates })

interface Act {
    language: string
    number: string
    position: number
    xml: string
    Text: {
        Entry: { type: string; textNumber: string | null; date: Date | null; title: string | null }
        Issue: { date: Date | null }
    }
}

const subject = (act: Act): string => `${act.language}/${act.number}#${act.position}`

function metaOf(act: Act): ActMeta {
    const iso = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null)
    return {
        language: act.language,
        issue: act.number,
        position: act.position,
        type: act.Text.Entry.type,
        textNumber: act.Text.Entry.textNumber,
        title: act.Text.Entry.title,
        date: iso(act.Text.Entry.date),
        issueDate: iso(act.Text.Issue.date),
    }
}

function noKey(model: string): string | null {
    if (model.startsWith("z-ai/") || model.startsWith("Aleph-Alpha/") || model.startsWith("baai/"))
        return process.env.HETZNER_KEY ? null : "no HETZNER_KEY; rule companions wait for one (nothing paid)"
    if (model.startsWith("claude-")) return process.env.ANTHROPIC_API_KEY ? null : "no ANTHROPIC_API_KEY; rule companions wait for one (nothing paid)"
    return null
}

// One pass over the queue: judge what the cache holds, send what it does not, store what passed.
export async function convertCandidates(acts: Act[], write = true): Promise<Outcome> {
    const outcome = empty(acts.length)
    const collected = await models.poll({ purpose: "rules" })

    const requests: ReturnType<typeof request>[] = []
    const passed: (Act & { model: string; xml: string; check: ReturnType<typeof judge>["check"] })[] = []
    for (const act of acts) {
        let findings: string | undefined
        for (const model of [MODEL, RETRY_MODEL]) {
            const built = request(model, subject(act), metaOf(act), act.xml, findings)
            const answer = await models.cached(built)
            if (!answer) {
                requests.push(built) // this attempt goes out now (submit also recognises in-flight)
                break
            }
            const verdict = judge(act.xml, xmlOf(answer.text))
            if (verdict.ok) {
                passed.push({ ...act, model, xml: xmlOf(answer.text)!, check: verdict.check })
                outcome.converted++
                break
            }
            if (model === RETRY_MODEL) {
                outcome.rejected++ // both attempts have answered, both failed the gate
                break
            }
            findings = (verdict.check.sources === 0 ? "no LegalSources: " : "") + verdict.findings
        }
    }

    if (!write) return outcome

    if (passed.length) {
        // The queue holds only acts without a companion (RuleDocument: none), so these are all
        // creates — never overwriting another source's row. The gate's numbers ride the row.
        await db.ruleDocument.createMany({
            data: passed.map((act) => {
                const check = act.check
                return {
                    language: act.language,
                    number: act.number,
                    position: act.position,
                    xml: act.xml,
                    valid: check.valid,
                    schemaError: check.schemaError,
                    grounded: check.grounded,
                    confined: check.confined,
                    obligations: check.obligations,
                    permissions: check.permissions,
                    prohibitions: check.prohibitions,
                    rules: check.rules,
                    source: act.model,
                }
            }),
            skipDuplicates: true,
        })
    }
    // Every request's model, not only the batch's first, names the key it needs: one that is
    // missing stops the stage politely, its own message, and the queue waits.
    const keyless = [...new Set(requests.map((request) => noKey(request.model)).filter((message): message is string => message !== null))]
    if (keyless.length) throw new Stop(keyless.join("; "))
    try {
        const summary = await models.submit(requests)
        outcome.submitted = summary.submitted
        outcome.waiting = collected.pending + summary.inFlight
    } catch (error) {
        if (!(error instanceof ModelError) || !error.message.includes("no batch API")) throw error
        let cursor = 0
        await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, requests.length) }, async () => {
                for (;;) {
                    const at = cursor++
                    if (at >= requests.length) return
                    await models.call(requests[at]!)
                    outcome.submitted++
                }
            }),
        )
    }
    return outcome
}

function log(label: string, outcome: Outcome, ms: number): void {
    console.log(
        `rules: ${label}: ${outcome.converted} converted, ${outcome.rejected} rejected, ${outcome.submitted} submitted, ` +
            `${outcome.waiting} awaiting a batch, of ${outcome.candidates} candidate(s)${DRY ? " (dry run: nothing sent or stored)" : ""}; ${ms} ms`,
    )
}

const select = () =>
    db.aknDocument.findMany({
        where: { Rules: null },
        include: { Text: { select: { Entry: { select: { type: true, textNumber: true, date: true, title: true } }, Issue: { select: { date: true } } } } },
        orderBy: { updatedAt: "desc" },
        take: BATCH,
    }) as Promise<Act[]>

export async function convertIssue(language: Language, number: string): Promise<void> {
    const acts = (await db.aknDocument.findMany({
        where: { language, number, Rules: null },
        include: { Text: { select: { Entry: { select: { type: true, textNumber: true, date: true, title: true } }, Issue: { select: { date: true } } } } },
    })) as unknown as Act[]
    const started = Date.now()
    log(`${language}/${number}`, await convertCandidates(acts, !DRY), Date.now() - started)
}

async function batch(): Promise<number> {
    const acts = await select()
    try {
        const outcome = await convertCandidates(acts, !DRY)
        log("batch", outcome, 0)
        return outcome.converted + outcome.submitted
    } catch (error) {
        if (!(error instanceof Stop)) throw error
        console.log(`rules: ${(error as Error).message}`)
        return 0
    }
}

if (import.meta.main) {
    const named = targets(process.argv.slice(2).filter((argument) => argument !== "--dry"))
    if (named.length) for (const { language, number } of named) await convertIssue(language, number)
    else await runStage("RULES", batch)
    await db.$disconnect()
}
