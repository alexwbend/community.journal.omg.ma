// The chat's rule questions: a question that carries a scenario is answered by the evaluator,
// deterministically - which norms apply, which are refuted, which stay unknown and what would
// decide them - and rendered as the professional's answer. The model is not asked to restate
// what a solver already decided.
//
// The scenario is a fenced JSON block in the question:
//
//   ```json
//   { "act": { "language": "ar", "number": "7391", "position": 2 },
//     "facts": [ { "relation": "https://…", "args": ["https://…", "500000 MAD"] } ],
//     "asOf": "2025-01-23",
//     "open": ["https://…"] }
//   ```
//
// A fact's args are IRIs (a string with a scheme), plain individuals (any other string), numbers,
// typed data ({ "type": "string", "value": "500000 MAD" }) or function expressions
// ({ "fun": "…", "args": […] }). `open` names the relations whose absence is a question, not a
// falsehood; `asOf` is the date whose consolidated expression applies.

import type { Atom, Evaluation, Term } from "./types"

export interface ActRef {
    language: string
    number: string
    position: number
}

export interface ScenarioRequest {
    act: ActRef
    facts: Atom[]
    asOf?: string
    open?: string[]
}

export type ScenarioReading = { kind: "none" } | { kind: "scenario"; request: ScenarioRequest } | { kind: "invalid"; reason: string }

const IRIs = /^[a-z][a-z0-9+.-]*:/i

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

class ReadingError extends Error {}

function term(value: unknown, at: string): Term {
    if (typeof value === "string") return IRIs.test(value) ? { kind: "ind", iri: value } : { kind: "ind", text: value }
    if (typeof value === "number") return { kind: "data", type: "number", value: String(value) }
    if (isObject(value) && typeof value.type === "string" && typeof value.value === "string") {
        return { kind: "data", type: value.type, value: value.value }
    }
    if (isObject(value) && typeof value.fun === "string" && Array.isArray(value.args)) {
        return { kind: "fun", name: value.fun, args: value.args.map((arg, index) => term(arg, `${at}.args[${index}]`)) }
    }
    if (isObject(value) && typeof value.var === "string") throw new ReadingError(`${at}: a case's facts are ground; "${value.var}" is a variable`)
    throw new ReadingError(`${at}: expected an IRI, a string, a number, { type, value } or { fun, args }`)
}

function atom(value: unknown, at: string): Atom {
    if (!isObject(value)) throw new ReadingError(`${at}: a fact is an object { relation, args }`)
    if (typeof value.relation !== "string" || !value.relation) throw new ReadingError(`${at}.relation: a fact names its relation's IRI`)
    if (value.args !== undefined && !Array.isArray(value.args)) throw new ReadingError(`${at}.args: a list of arguments`)
    return { relation: value.relation, args: (value.args ?? []).map((arg, index) => term(arg, `${at}.args[${index}]`)) }
}

function act(value: unknown): ActRef {
    if (!isObject(value)) throw new ReadingError('"act": an object { language, number, position } naming the companion')
    const { language, number, position } = value
    if (typeof language !== "string" || !language) throw new ReadingError('"act.language": the edition, e.g. "ar"')
    if (typeof number !== "string" || !number) throw new ReadingError('"act.number": the issue number, e.g. "7391"')
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0) throw new ReadingError('"act.position": the act\'s position in the issue')
    return { language, number, position }
}

function request(value: Record<string, unknown>): ScenarioRequest {
    const parsed: ScenarioRequest = { act: act(value.act), facts: [] }
    if (value.facts !== undefined) {
        if (!Array.isArray(value.facts)) throw new ReadingError('"facts": a list of { relation, args }')
        parsed.facts = value.facts.map((fact, index) => atom(fact, `facts[${index}]`))
    }
    if (value.asOf !== undefined) {
        if (typeof value.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.asOf)) throw new ReadingError('"asOf": an ISO date, YYYY-MM-DD')
        parsed.asOf = value.asOf
    }
    if (value.open !== undefined) {
        if (!Array.isArray(value.open) || value.open.some((relation) => typeof relation !== "string")) throw new ReadingError('"open": a list of relation IRIs')
        parsed.open = value.open as string[]
    }
    return parsed
}

// The scenario block a question carries, if any: the fenced JSON objects with an "act" key.
export function readScenario(question: string): ScenarioReading {
    const fences = question.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)
    for (const fence of fences) {
        let value: unknown
        try {
            value = JSON.parse(fence[1]!)
        } catch {
            continue // not JSON: some other block, not a scenario
        }
        if (!isObject(value) || value.act === undefined) continue
        try {
            return { kind: "scenario", request: request(value) }
        } catch (error) {
            return { kind: "invalid", reason: error instanceof ReadingError || error instanceof Error ? error.message : String(error) }
        }
    }
    return { kind: "none" }
}

// A term as the answer shows it: individuals by their IRI's own name, data by its lexical value.
export function termText(term: Term): string {
    switch (term.kind) {
        case "var":
            return term.name
        case "ind":
            return term.iri ?? term.text ?? ""
        case "data":
            return term.value
        case "fun":
            return `${term.name}(${term.args.map(termText).join(", ")})`
    }
}

const MODALITIES: Record<string, string> = {
    Obligation: "obligation",
    Permission: "permission",
    Prohibition: "prohibition",
    Right: "right",
    Compliance: "compliance",
    Reparation: "reparation",
    Constitutive: "constitutive",
}

// The evaluation as the professional reads it: the verdict per norm, anchored in its eIds, with
// the applied overrides, the proof lines and the facts that would decide an unknown.
export function renderEvaluation(act: ActRef, evaluation: Evaluation, findings: readonly string[] = []): string {
    const lines: string[] = []
    const where = `${act.language}/${act.number}/${act.position}`
    lines.push(`Rules of act ${where} - evaluated by the ${evaluation.backend} backend${evaluation.asOf ? ` as of ${evaluation.asOf}` : ""}.`)

    for (const verdict of evaluation.norms) {
        const modality = MODALITIES[verdict.modality] ?? verdict.modality.toLowerCase()
        lines.push("")
        lines.push(`${verdict.norm} (${modality}): ${verdict.outcome}`)
        if (verdict.justification.sources.length) lines.push(`  sources: ${verdict.justification.sources.join(", ")}`)
        if (verdict.justification.overrides.length) lines.push(`  overrides applied: ${verdict.justification.overrides.join(", ")}`)
        if (verdict.justification.proof?.length) {
            lines.push("  proof:")
            for (const line of verdict.justification.proof) lines.push(`    ${line}`)
        }
        const missing = evaluation.missing.filter((fact) => fact.changes === verdict.norm)
        if (missing.length) {
            lines.push("  would be decided by:")
            for (const fact of missing) lines.push(`    ${fact.atom.relation.split(/[#/]/).pop()}(${fact.atom.args.map(termText).join(", ")})`)
        }
    }

    if (evaluation.missing.length === 0 && evaluation.norms.every((verdict) => verdict.outcome === "proved")) {
        lines.push("")
        lines.push("Every statement applies and is proved under this case.")
    }
    if (findings.length) {
        lines.push("")
        lines.push("Notes - what the companion states that this reading could not carry:")
        for (const finding of findings) lines.push(`  - ${finding}`)
    }
    return lines.join("\n")
}
