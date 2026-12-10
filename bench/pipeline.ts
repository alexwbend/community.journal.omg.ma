// The legal AI as a bench "model": an item's question goes through the product's own
// path - retrieval over the corpus, the case reader confined to acts with a rules
// companion, the s(CASP) evaluator deciding a case, and the confined answer with the
// product's model - and what it did (which tools it reached, how many passages, whether
// the evaluator ruled) is recorded in the reply's meta. A run therefore says whether the
// rules engine was reached for an item, instead of leaving it to assumption.
//
// It needs the deployment's environment: DATABASE_URL and HETZNER_KEY (secrets/api.env
// on the bench service), because it is the api's code, not a model endpoint.
import type { ActRef, Evaluation, ScenarioRequest } from "../core/services/evaluate"
import type { ModelAdapter } from "./lib"

// The engine that decides, as the chat decides: s(CASP) when the machine has it,
// the reference oracle when it is absent or its run fails.
async function decide(base: ReturnType<typeof import("../core/services/evaluate").normalize>, request: ScenarioRequest): Promise<Evaluation> {
    const evaluator = await import("../core/services/evaluate")
    if (evaluator.scaspAvailable()) {
        try {
            return await evaluator.evaluateScaspAsync(base, { facts: request.facts, asOf: request.asOf, open: request.open })
        } catch {
            // the oracle answers; the meta records which engine spoke via its own findings
        }
    }
    return evaluator.evaluate(base, { facts: request.facts, asOf: request.asOf, open: request.open })
}

export function pipeline(options: { rules?: boolean } = {}): ModelAdapter {
    const rules = options.rules ?? true
    return {
        id: `pipeline:legal-ai${rules ? "+rules" : ""}`,
        async call(prompt, item) {
            const [{ retrieve, numbered, confinedTo, CONFINEMENT }, database] = await Promise.all([import("../services/chat/retrieval"), import("../services/database")])
            const found = await retrieve(item.question)
            const tools = ["search"]
            const meta: Record<string, unknown> = { passages: found.passages.length, searched: found.searched, mode: found.mode, rules: false }
            if (found.passages.length === 0) {
                return { text: `The corpus holds nothing for: ${item.question}`, tools, meta }
            }

            // The case the question describes, read against the acts that have a rules
            // companion - the same reader the chat uses - and decided by the same solver.
            let verdict: string | undefined
            if (rules) {
                const [{ readCase }, evaluator] = await Promise.all([import("../services/chat/rules"), import("../core/services/evaluate")])
                const rows = await database.default.ruleDocument.findMany({
                    select: { xml: true, language: true, number: true, position: true, Text: { select: { Entry: { select: { title: true, date: true } } } } },
                })
                const companions = rows.map((row) => ({
                    act: { language: row.language, number: row.number, position: row.position },
                    title: row.Text.Entry.title,
                    date: row.Text.Entry.date?.toISOString().slice(0, 10) ?? null,
                    relations: evaluator.relationVocabulary(evaluator.normalize(row.xml)),
                }))
                const reading = await readCase(item.question, [], companions, "bench")
                if (reading.kind === "case") {
                    const request = reading.request
                    const row = rows.find((entry) => entry.language === request.act.language && entry.number === request.act.number && entry.position === request.act.position)
                    if (row) {
                        tools.push("evaluate_case")
                        const base = evaluator.normalize(row.xml)
                        const evaluation = await decide(base, request)
                        const context = {
                            title: row.Text.Entry.title,
                            date: row.Text.Entry.date?.toISOString().slice(0, 10) ?? null,
                        }
                        const view = evaluator.evaluationView(request.act as ActRef, evaluation, base.findings, context)
                        verdict = evaluator.evaluationText(view)
                        meta.rules = true
                    }
                }
            }

            const { compose } = await import("../services/chat/model")
            const answer = await compose({
                system: CONFINEMENT + confinedTo(found.mode),
                prompt: `${numbered(found.passages)}${verdict ? `\n\nVerdict of the rules engine (decided, not to be restated):\n${verdict}` : ""}\n\n${prompt}`,
                subject: "bench",
                say: () => {},
                timeoutMs: 120_000,
            })
            return {
                text: answer.text,
                usage: { inputTokens: answer.inputTokens, outputTokens: answer.outputTokens },
                tools,
                meta,
            }
        },
    }
}
