// The legal AI as a bench "model": an item's question goes through the product's own
// path - retrieval over the corpus, the case reader confined to acts with a rules
// companion, the s(CASP) evaluator deciding a case, and then an answer - and what it
// did (which tools it reached, how many passages, whether the evaluator ruled) is
// recorded in the reply's meta. A run therefore says whether the rules engine was
// reached for an item, instead of leaving it to assumption.
//
// It adapts to the subbenchmark it answers for (the Task): an MCQ is asked for option
// texts (and never for a refusal it could instead decide), an open question for prose.
// Three forks answer:
//   pipeline           the product's own model call (services/chat/model.ts)
//   pipeline+savant    SubQ's Savant, the same confined prompt
//   pipeline+snap      SubQ's Snap decision model, which scores the options - MCQ only
//   pipeline+retrieval no model: the passages are the answer, so the score is retrieval's
//                      ceiling (did the context carry the gold answer at all)
//
// It needs the deployment's environment: DATABASE_URL and HETZNER_KEY (secrets/api.env
// on the bench service) for the product fork; SUBQ_API_KEY for the SubQ forks.
import type { Task } from "./lib"
import type { ModelAdapter } from "./lib"
import { send, subq } from "./models"

// What the model wrote as the option texts it chose, so the task's own parse reads it.
const asOptions = (selected: string[]) => JSON.stringify(selected)

// The decision model's answer for an MCQ: the options it scores at or above a half,
// or its top choice when none is. Probabilities are kept for calibration.
async function decideOptions(item: { question: string; options?: string[] }, passages: { text: string }[]): Promise<{
    selected: string[]
    probabilities: Record<string, number>
    confidence?: number
    usage?: Record<string, number>
}> {
    const apiKey = process.env.SUBQ_API_KEY
    if (!apiKey) throw new Error("the snap fork needs SUBQ_API_KEY")
    const base = (process.env.SUBQ_BASE_URL ?? "https://api.subq.ai/v1").replace(/\/+$/, "")
    const model = process.env.SUBQ_DECISION_MODEL ?? "subq-snap-1.3"
    const options = item.options ?? []
    // Snap's contract, as the categorizer uses it (core/enrichers/categorize.ts):
    // state is what is judged, and a choice question's criteria are an object of
    // option → description (null when none), answered as probabilities over them.
    const state = { question: item.question, passages: passages.map((passage) => passage.text) }
    const questions = {
        pick: {
            type: "choice",
            instructions: "Which options are correct answers to the question, according to the passages? Choose every option they support.",
            criteria: Object.fromEntries(options.map((option) => [option, null])),
        },
    }
    const response = await send(`${base}/systemone`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, state, questions }),
        // Bounded: a provider that never answers must not hold a run open (it did).
        signal: AbortSignal.timeout(120_000),
    })
    if (!response.ok) throw new Error(`snap ${model}: HTTP ${response.status} ${await response.text()}`)
    const body = (await response.json()) as {
        answers?: Record<string, { choice?: string; probabilities?: Record<string, number>; confidence?: number }>
        usage?: { input_tokens?: number; output_tokens?: number }
    }
    const answer = body.answers?.pick
    const probabilities = answer?.probabilities ?? {}
    const selected = options.filter((option) => (probabilities[option] ?? 0) >= 0.5)
    if (!selected.length && answer?.choice) selected.push(answer.choice)
    const usage = { inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0 }
    return { selected, probabilities, confidence: answer?.confidence, usage }
}

// Arabic and French answers are compared as the corpus could carry them: case, spacing,
// diacritics and the alef/ya/ta-marbuta variants a text and a question spell differently.
const fold = (text: string) =>
    text
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
        .replace(/[أإآا]/g, "ا")
        .replace(/ى/g, "ي")
        .replace(/ة/g, "ه")
        .replace(/\s+/g, " ")
        .trim()

export function pipeline(options: { rules?: boolean; task?: Task; answer?: "product" | "savant" | "snap" | "retrieval" } = {}): ModelAdapter {
    // Retrieval never reaches the rules stage: its id does not claim one.
    const answer = options.answer ?? "product"
    const rules = answer === "retrieval" ? false : (options.rules ?? true)
    const kind = options.task?.manifest.kind
    const savant = answer === "savant" ? subq() : null
    return {
        id: `pipeline:legal-ai${answer === "product" ? "" : `+${answer}`}${rules ? "+rules" : ""}`,
        async call(prompt, item) {
            const [{ retrieve, numbered, confinedTo, CONFINEMENT }, database] = await Promise.all([import("../services/chat/retrieval"), import("../services/database")])
            const found = await retrieve(item.question)
            const tools = ["search"]
            const meta: Record<string, unknown> = { answer, passages: found.passages.length, searched: found.searched, mode: found.mode, rules: false }
            if (found.passages.length === 0) {
                return { text: `The corpus holds nothing for: ${item.question}`, tools, meta }
            }

            // The retrieval-only fork: no model call, the passages are the answer. What the
            // task then scores is whether retrieval carried the gold answer at all - the
            // ceiling every answering fork is bounded by.
            if (answer === "retrieval") {
                const body = fold(found.passages.map((passage) => passage.text).join("\n"))
                const carried = (item.answers ?? []).filter((gold) => body.includes(fold(gold)))
                meta.carried = carried.length
                meta.gold = item.answers?.length ?? 0
                return { text: found.passages.map((passage) => passage.text).join("\n"), tools, meta }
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
                        const scenario = { facts: request.facts, asOf: request.asOf, open: request.open }
                        const evaluation = evaluator.scaspAvailable()
                            ? await evaluator.evaluateScaspAsync(base, scenario).catch(() => evaluator.evaluate(base, scenario))
                            : evaluator.evaluate(base, scenario)
                        const context = { title: row.Text.Entry.title, date: row.Text.Entry.date?.toISOString().slice(0, 10) ?? null }
                        verdict = evaluator.evaluationText(evaluator.evaluationView(request.act, evaluation, base.findings, context))
                        meta.rules = true
                    }
                }
            }

            // The per-benchmark adaptation: an MCQ is answered as one - option texts,
            // decided rather than refused when the passages are thin.
            const adaptation =
                kind === "mcq"
                    ? "\nThis question is multiple-choice: answer with a JSON array of the exact texts of the correct options, nothing else. If the passages do not settle every option, choose the options they best support rather than refusing."
                    : ""

            // The decision fork: Snap scores the options against the passages instead of
            // writing prose. Only an item with options can be decided.
            if (answer === "snap" && item.options?.length) {
                const decided = await decideOptions(item, found.passages)
                tools.push("decide")
                meta.probabilities = decided.probabilities
                meta.confidence = decided.confidence
                return { text: asOptions(decided.selected), usage: decided.usage, tools, meta }
            }

            const context = `${numbered(found.passages)}${verdict ? `\n\nVerdict of the rules engine (decided, not to be restated):\n${verdict}` : ""}`
            const system = CONFINEMENT + confinedTo(found.mode) + adaptation
            if (savant) {
                const reply = await savant.call(`${system}\n\n${context}\n\n${prompt}`, item)
                return { text: reply.text, usage: reply.usage, tools, meta }
            }

            const { compose } = await import("../services/chat/model")
            const composed = await compose({
                system,
                prompt: `${context}\n\n${prompt}`,
                subject: "bench",
                say: () => {},
                timeoutMs: 120_000,
            })
            return {
                text: composed.text,
                usage: { inputTokens: composed.inputTokens, outputTokens: composed.outputTokens },
                tools,
                meta,
            }
        },
    }
}
