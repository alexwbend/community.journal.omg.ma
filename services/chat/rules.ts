// Reading a professional's question as a case: which companion act they mean, and the facts
// they stated, extracted by the model against the act's own vocabulary. The extraction decides
// nothing - it only fills the evaluator's scenario, and every value it returns goes through the
// scenario reader before the solver ever sees it. A message that is not a concrete case comes
// back as none, and the ordinary retrieval answer takes it; a message that is a case but names
// no act comes back as the candidate acts, so the chat can ask instead of guess.

import { readRequest } from "../../core/services/evaluate"
import type { ActRef, ScenarioRequest, Term } from "../../core/services/evaluate"
import { compose } from "./model"

// One act that has a rules companion, as the extraction sees it: what it is, and the relations
// its norms speak of (with examples, so values can be matched to the right argument).
export interface Companion {
    act: ActRef
    title: string | null
    date: string | null
    relations: { relation: string; arity: number; examples: string[] }[]
}

// What the model read: a case against one act, a case whose act it cannot pin (the candidates
// are for the professional to choose from), or no case at all.
export type CaseReading = { kind: "case"; request: ScenarioRequest } | { kind: "ambiguous"; candidates: ActRef[] } | { kind: "none" }

const EXTRACTION = `You read one message a professional sent to a Moroccan legal-information chat and, when it describes a concrete case against one of the acts listed, write that case as JSON for a rule evaluator. You never answer the question yourself, and you never invent facts.

For each act, the relations its rules speak of are listed with their arguments and examples. Use the relations exactly as written (full IRIs), and only from the act you chose.

Answer with ONE JSON object and nothing else - no prose, no code fence:
{"act": null}
when the message does not describe a case against one of these acts;
{"act": null, "candidates": [{"language": "ar", "number": "7391", "position": 2}]}
when it describes a case but does not make clear which of these acts it is about (list every act it could plausibly mean);
otherwise:
{"act": {"language": "ar", "number": "7391", "position": 2},
 "facts": [{"relation": "<relation IRI>", "args": ["<arg>", ...]}],
 "asOf": "YYYY-MM-DD",
 "open": ["<relation IRI>"]}

Rules:
- Pick an act only when the message clearly concerns it - its number, its title, its subject, or an earlier turn. If none clearly fits, "act" is null.
- "facts": ONLY what the professional stated or clearly implied. An argument is a string exactly as written ("500000 MAD"), a number as a number, or an IRI only when the message gives one. Never invent values, entities or amounts.
- "open": every relation of the chosen act's list that the message leaves unanswered and that a verdict could depend on. If the message's own facts settle a relation (a stated amount is above a threshold), do not mark it open. If in doubt, mark it open.
- "asOf": only when the message names the date whose law applies.
- Omit the keys you have nothing for. If a value is unclear, leave that fact out and put its relation in "open".
- When "The case so far" is given, the message continues it: answer with the whole case - its act and every fact it already holds, exactly as written - changed only by what the message adds or corrects, and with the relations the message now settles taken out of "open". Start a new case only when the message clearly describes a different one.`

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

function actRef(value: unknown): ActRef | null {
    if (!isObject(value)) return null
    const { language, number, position } = value
    if (typeof language !== "string" || !language) return null
    if (typeof number !== "string" || !number) return null
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0) return null
    return { language, number, position }
}

// A case back in the JSON the extraction writes, so the model amends what it is shown in the
// shape it answers with.
function termSource(term: Term): unknown {
    switch (term.kind) {
        case "var":
            return term.name
        case "ind":
            return term.iri ?? term.text ?? ""
        case "data":
            return term.type === "number" && Number.isFinite(Number(term.value)) ? Number(term.value) : { type: term.type, value: term.value }
        case "fun":
            return { fun: term.name, args: term.args.map(termSource) }
    }
}

export function caseSource(request: ScenarioRequest): Record<string, unknown> {
    return {
        act: request.act,
        facts: request.facts.map((fact) => ({ relation: fact.relation, args: fact.args.map(termSource) })),
        ...(request.asOf ? { asOf: request.asOf } : {}),
        ...(request.open?.length ? { open: request.open } : {}),
    }
}

// A model answer as the reading it is: the JSON object it wrote, validated. Pure, so the shape is
// tested without a model.
export function readCaseAnswer(raw: string): CaseReading {
    const json = /\{[\s\S]*\}/.exec(raw)?.[0]
    if (!json) return { kind: "none" }
    let value: unknown
    try {
        value = JSON.parse(json)
    } catch {
        return { kind: "none" }
    }
    if (!isObject(value)) return { kind: "none" }
    if (value.act === null || value.act === undefined) {
        const candidates = Array.isArray(value.candidates) ? value.candidates.map(actRef).filter((entry): entry is ActRef => entry !== null) : []
        return candidates.length ? { kind: "ambiguous", candidates } : { kind: "none" }
    }
    try {
        return { kind: "case", request: readRequest(value) }
    } catch {
        return { kind: "none" }
    }
}

const sameAct = (left: ActRef, right: ActRef): boolean => left.language === right.language && left.number === right.number && left.position === right.position

// A reading held to the acts that exist: a case against an act with no companion is no case, and
// a candidate that is not one of them is not offered. The model names acts; it does not make them.
export function confine(reading: CaseReading, companions: readonly Companion[]): CaseReading {
    const known = (act: ActRef): boolean => companions.some((companion) => sameAct(companion.act, act))
    if (reading.kind === "case") return known(reading.request.act) ? reading : { kind: "none" }
    if (reading.kind === "ambiguous") {
        const candidates = reading.candidates.filter(known)
        return candidates.length ? { kind: "ambiguous", candidates } : { kind: "none" }
    }
    return reading
}

// The case a message describes, as the model reads it against the companions' vocabularies.
// `prior` is the case the conversation last decided on: a follow-up ("revenue was 600k") amends
// it, so the facts stated turns ago are carried by the case itself and not by how much of the
// thread still fits in the prompt.
export async function readCase(
    text: string,
    history: readonly { role: string; text: string }[],
    companions: readonly Companion[],
    subject: string,
    prior: ScenarioRequest | null = null,
): Promise<CaseReading> {
    if (companions.length === 0) return { kind: "none" }
    const turns = history
        .slice(-4)
        .map((message) => `${message.role === "user" ? "professional" : "assistant"}: ${truncate(message.text, 600)}`)
        .join("\n")
    const prompt = [
        "Acts with a rules companion:",
        actsList(companions),
        ...(turns ? ["", "The conversation so far:", turns] : []),
        ...(prior ? ["", "The case so far:", JSON.stringify(caseSource(prior))] : []),
        "",
        "The message:",
        text,
    ].join("\n")

    try {
        // Bounded at 90s: the extraction is an aid, not the answer - past that, retrieval takes
        // the question and no professional waits on a reading that may never land.
        const answer = await compose({ system: EXTRACTION, prompt, subject, say: () => {}, timeoutMs: 90_000 })
        return confine(readCaseAnswer(answer.text), companions)
    } catch {
        // The extraction is an aid, not the answer: when it cannot run, ordinary chat takes over.
        return { kind: "none" }
    }
}
