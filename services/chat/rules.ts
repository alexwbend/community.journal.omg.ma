// Reading a professional's question as a case: which companion act they mean, and the facts
// they stated, extracted by the model against the act's own vocabulary. The extraction decides
// nothing - it only fills the evaluator's scenario, and every value it returns goes through the
// scenario reader before the solver ever sees it. A message that is not a concrete case comes
// back as null, and the ordinary retrieval answer takes it.

import { readRequest } from "../../core/services/evaluate"
import type { ScenarioRequest } from "../../core/services/evaluate"
import { compose } from "./model"

// One act that has a rules companion, as the extraction sees it: what it is, and the relations
// its norms speak of (with examples, so values can be matched to the right argument).
export interface Companion {
    act: { language: string; number: string; position: number }
    title: string | null
    date: string | null
    relations: { relation: string; arity: number; examples: string[] }[]
}

const EXTRACTION = `You read one message a professional sent to a Moroccan legal-information chat and, when it describes a concrete case against one of the acts listed, write that case as JSON for a rule evaluator. You never answer the question yourself, and you never invent facts.

For each act, the relations its rules speak of are listed with their arguments and examples. Use the relations exactly as written (full IRIs), and only from the act you chose.

Answer with ONE JSON object and nothing else - no prose, no code fence:
{"act": null}
when the message does not describe a concrete case against one of these acts; otherwise:
{"act": {"language": "ar", "number": "7391", "position": 2},
 "facts": [{"relation": "<relation IRI>", "args": ["<arg>", ...]}],
 "asOf": "YYYY-MM-DD",
 "open": ["<relation IRI>"]}

Rules:
- Pick an act only when the message clearly concerns it - its number, its title, its subject, or an earlier turn. If none clearly fits, "act" is null.
- "facts": ONLY what the professional stated or clearly implied. An argument is a string exactly as written ("500000 MAD"), a number as a number, or an IRI only when the message gives one. Never invent values, entities or amounts.
- "open": every relation of the chosen act's list that the message leaves unanswered and that a verdict could depend on. If the message's own facts settle a relation (a stated amount is above a threshold), do not mark it open. If in doubt, mark it open.
- "asOf": only when the message names the date whose law applies.
- Omit the keys you have nothing for. If a value is unclear, leave that fact out and put its relation in "open".`

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function truncate(text: string, limit: number): string {
    return text.length <= limit ? text : `${text.slice(0, limit)}…`
}

function actsList(companions: readonly Companion[]): string {
    return companions
        .map((companion) => {
            const where = `${companion.act.language}/${companion.act.number}/${companion.act.position}`
            const title = companion.title ? ` "${companion.title}"` : ""
            const date = companion.date ? ` (${companion.date})` : ""
            const relations = companion.relations
                .map((relation) => {
                    const args = relation.arity === 1 ? "1 arg" : `${relation.arity} args`
                    const examples = relation.examples.length ? ` - e.g. ${relation.examples.join("; ")}` : ""
                    return `    ${relation.relation} (${args})${examples}`
                })
                .join("\n")
            return `${where}${title}${date}\n${relations}`
        })
        .join("\n\n")
}

// The case a message describes, or null when it does not describe one against a companion act.
export async function readCase(
    text: string,
    history: readonly { role: string; text: string }[],
    companions: readonly Companion[],
    subject: string,
): Promise<ScenarioRequest | null> {
    if (companions.length === 0) return null
    const turns = history
        .slice(-4)
        .map((message) => `${message.role === "user" ? "professional" : "assistant"}: ${truncate(message.text, 600)}`)
        .join("\n")
    const prompt = [
        "Acts with a rules companion:",
        actsList(companions),
        ...(turns ? ["", "The conversation so far:", turns] : []),
        "",
        "The message:",
        text,
    ].join("\n")

    let raw: string
    try {
        raw = (await compose({ system: EXTRACTION, prompt, subject, say: () => {} })).text
    } catch {
        // The extraction is an aid, not the answer: when it cannot run, ordinary chat takes over.
        return null
    }
    const json = /\{[\s\S]*\}/.exec(raw)?.[0]
    if (!json) return null
    let value: unknown
    try {
        value = JSON.parse(json)
    } catch {
        return null
    }
    if (!isObject(value) || value.act === null || value.act === undefined) return null
    try {
        return readRequest(value)
    } catch {
        return null
    }
}
