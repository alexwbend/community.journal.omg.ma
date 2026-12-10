// The chat's rule questions, read and written: a question (or a model's answer) carrying a
// scenario becomes the evaluator's request, and an evaluation becomes the answer a professional
// can act on - what applies, what does not, what stays undecided, and why. Pure, so it runs
// everywhere; the solver's own tests live in scasp.test.ts.

import type { Atom, Evaluation, Formula, MissingFact, NormVerdict, RuleBase, Term } from "./types"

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

// A scenario's JSON as the evaluator's request: the shape the chat's scenario block carries and
// the model's extraction answers with. Throws a readable error on malformed input.
export function readRequest(value: unknown): ScenarioRequest {
    if (!isObject(value)) throw new ReadingError('a scenario is a JSON object: { act, facts, asOf, open }')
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
            return { kind: "scenario", request: readRequest(value) }
        } catch (error) {
            return { kind: "invalid", reason: error instanceof Error ? error.message : String(error) }
        }
    }
    return { kind: "none" }
}

// --- reading back: how an answer shows a term, a rule and a why -------------------------

// The last segment of an IRI: how a term reads in an answer.
export function local(iri: string): string {
    const cut = Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/"))
    return cut === -1 ? iri : iri.slice(cut + 1)
}

// An IRI's own name for a reader: its last segment, and for structured eIds the meaningful
// tail (#art_1__para_1 reads "para 1", ...#att_3__annex_3 reads "annex 3").
function humanIri(iri: string): string {
    const tail = local(iri)
    const part = tail.includes("__") ? tail.slice(tail.lastIndexOf("__") + 2) : tail
    return part.replace(/_/g, " ")
}

// A term as the professional reads it: an individual by the name its IRI ends with, data by
// its lexical value.
export function termText(term: Term): string {
    switch (term.kind) {
        case "var":
            return term.name
        case "ind":
            return term.iri ? humanIri(term.iri) : (term.text ?? "")
        case "data":
            return term.value
        case "fun":
            return `${local(term.name)}(${term.args.map(termText).join(", ")})`
    }
}

export function atomText(atom: Atom): string {
    const name = local(atom.relation)
    return atom.args.length ? `${name}(${atom.args.map(termText).join(", ")})` : name
}

// A term with its IRI whole: the vocabulary examples the extraction prompt shows.
function termSource(term: Term): string {
    switch (term.kind) {
        case "var":
            return `?${term.name}`
        case "ind":
            return term.iri ?? term.text ?? ""
        case "data":
            return term.value
        case "fun":
            return `${term.name}(${term.args.map(termSource).join(", ")})`
    }
}

function atomSource(atom: Atom): string {
    return `${atom.relation}(${atom.args.map(termSource).join(", ")})`
}

function formulaText(formula: Formula): string {
    switch (formula.kind) {
        case "true":
            return ""
        case "atom":
            return atomText(formula.atom)
        case "and":
            return formula.formulas.map(formulaText).filter(Boolean).join(" and ")
        case "or":
            return formula.formulas.map(formulaText).filter(Boolean).join(" or ")
        case "neg":
            return `not ${formulaText(formula.formula)}`
        case "deontic":
            return `${formula.deontic.modality.toLowerCase()} ${formulaText(formula.deontic.content)}`.trim()
        case "violation":
            return `violation of ${formula.norm}`
    }
}

// The relations a formula names, without arguments: the statement's subject when no ground
// instance decided it.
function heads(formula: Formula): string[] {
    const names: string[] = []
    const walk = (value: Formula): void => {
        switch (value.kind) {
            case "atom":
                names.push(local(value.atom.relation))
                break
            case "and":
            case "or":
                value.formulas.forEach(walk)
                break
            case "neg":
                walk(value.formula)
                break
            case "deontic":
                walk(value.deontic.content)
                break
        }
    }
    walk(formula)
    return [...new Set(names)]
}

// An eId as the act's reader finds it: #art_1__para_1__list_1 reads "art 1, para 1, list 1".
function sourceText(source: string): string {
    return source
        .replace(/^#/, "")
        .split("__")
        .map((part) => part.replace(/_/g, " "))
        .join(", ")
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

function statement(verdict: NormVerdict): string {
    const modality = MODALITIES[verdict.modality] ?? verdict.modality.toLowerCase()
    const content = verdict.outcome === "proved" ? formulaText(verdict.content) : heads(verdict.content).join(", ")
    return `[${modality}] ${content || "the statement"}`
}

// One atom of a proof line: r_<relation>_<arity>(args) is a fact that held,
// f_r_<relation>_<arity>(args) a fact that did not.
interface ProofAtom {
    relation: string
    args: string[]
    negative: boolean
}

function splitArgs(text: string): string[] {
    const args: string[] = []
    let depth = 0
    let quoted = false
    let start = 0
    for (let index = 0; index < text.length; index++) {
        const char = text[index]!
        if (char === "'") quoted = !quoted
        else if (!quoted && char === "(") depth++
        else if (!quoted && char === ")") depth--
        else if (!quoted && depth === 0 && char === ",") {
            args.push(text.slice(start, index).trim())
            start = index + 1
        }
    }
    const last = text.slice(start).trim()
    if (last) args.push(last)
    return args.map((arg) => arg.replace(/^'|'$/g, ""))
}

function proofAtoms(proof: readonly string[]): ProofAtom[] {
    const atoms: ProofAtom[] = []
    for (const raw of proof) {
        const line = raw.trim()
        const positive = /^r_(.+)_(\d+)\((.*)\)$/.exec(line)
        const negative = /^f_r_(.+)_(\d+)\((.*)\)$/.exec(line)
        const match = positive ?? negative
        if (!match) continue
        atoms.push({ relation: match[1]!, args: splitArgs(match[3]!), negative: !positive })
    }
    return atoms
}

function proofAtomText(atom: ProofAtom): string {
    const args = atom.args.map((arg) => {
        if (/^_\d+$/.test(arg)) return "the subject"
        return IRIs.test(arg) ? humanIri(arg) : arg
    })
    return `${atom.relation}(${args.join(", ")})`
}

// One line per relation and arity: when the same condition failed in several groundings, the
// one with named arguments says the most - "annualRevenuesExceed(acme, 1000000 MAD)" over
// "annualRevenuesExceed(the subject, 1000000 MAD)".
function distinct(atoms: readonly ProofAtom[]): ProofAtom[] {
    const byShape = new Map<string, ProofAtom>()
    const anonymous = (atom: ProofAtom): boolean => atom.args.some((arg) => /^_\d+$/.test(arg))
    for (const atom of atoms) {
        const shape = `${atom.relation}/${atom.args.length}`
        const known = byShape.get(shape)
        if (!known || (anonymous(known) && !anonymous(atom))) byShape.set(shape, atom)
    }
    return [...byShape.values()]
}

function reason(verdict: NormVerdict, missing: readonly MissingFact[]): string[] {
    if (verdict.outcome === "proved") {
        const held = distinct(proofAtoms(verdict.justification.proof ?? []).filter((atom) => !atom.negative))
        return held.length ? [`because: ${held.map(proofAtomText).join("; ")}`] : []
    }
    if (verdict.outcome === "refuted") {
        const overridden = verdict.justification.overrides.map((edge) => edge.split("->")[0]!)
        if (overridden.length) return [`overridden by: ${[...new Set(overridden)].join(", ")}`]
        const failed = distinct(proofAtoms(verdict.justification.proof ?? []).filter((atom) => atom.negative))
        return failed.length ? [`not met: ${failed.map(proofAtomText).join("; ")}`] : ["its conditions are not met in this case"]
    }
    const deciding = missing.filter((fact) => fact.changes === verdict.norm).map((fact) => atomText(fact.atom))
    return deciding.length ? [`would be decided by: ${[...new Set(deciding)].join("; ")}`] : ["the case leaves this undecided"]
}

export interface EvaluationContext {
    title?: string | null
    date?: string | null
}

// The evaluation as the professional reads it: the act, then what applies, what does not, and
// what stays undecided - each statement with its article and its why, never the solver's
// internal names.
export function renderEvaluation(act: ActRef, evaluation: Evaluation, findings: readonly string[] = [], context: EvaluationContext = {}): string {
    const lines: string[] = []
    const where = `Act ${act.language}/${act.number}/${act.position}`
    lines.push(context.title ? `${where} - ${context.title}` : where)
    if (context.date) lines.push(`Published ${context.date}.`)
    const backend = evaluation.backend === "scasp" ? "s(CASP)" : evaluation.backend
    lines.push(`Decided by the ${backend} engine${evaluation.asOf ? `, as of ${evaluation.asOf}` : ""}.`)

    if (evaluation.norms.length === 0) {
        lines.push("")
        lines.push("This companion states no statements the evaluator can decide.")
    }

    const groups: [string, NormVerdict["outcome"]][] = [
        ["What applies", "proved"],
        ["What does not apply", "refuted"],
        ["Undecided", "unknown"],
    ]
    for (const [heading, outcome] of groups) {
        const verdicts = evaluation.norms.filter((verdict) => verdict.outcome === outcome)
        if (verdicts.length === 0) continue
        lines.push("")
        lines.push(`${heading} (${verdicts.length}):`)
        for (const verdict of verdicts) {
            const sources = verdict.justification.sources.map(sourceText)
            lines.push(`  ${verdict.norm}  ${statement(verdict)}${sources.length ? ` - ${sources.join("; ")}` : ""}`)
            for (const why of reason(verdict, evaluation.missing)) lines.push(`      ${why}`)
        }
    }

    const allProved = evaluation.norms.every((verdict) => verdict.outcome === "proved")
    if (evaluation.missing.length === 0 && allProved && evaluation.norms.length > 0) {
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

// The case as the evaluator read it, echoed back so the professional can correct one fact
// instead of re-sending the whole question.
export function renderCase(request: ScenarioRequest): string {
    if (request.facts.length === 0 && !request.open?.length) return ""
    const lines = ["Your case:"]
    for (const fact of request.facts) lines.push(`  ${atomText(fact)}`)
    if (request.open?.length) lines.push(`  open: ${request.open.map(local).join(", ")}`)
    return lines.join("\n")
}

// One relation a companion's norms speak of: its IRI, the arguments they give it, and examples
// of it as written - the vocabulary a question's case is read against.
export interface RelationUse {
    relation: string
    arity: number
    examples: string[]
}

export function relationVocabulary(base: RuleBase): RelationUse[] {
    const uses = new Map<string, RelationUse>()
    const walk = (formula: Formula): void => {
        switch (formula.kind) {
            case "atom": {
                const use = uses.get(formula.atom.relation) ?? { relation: formula.atom.relation, arity: 0, examples: [] }
                use.arity = Math.max(use.arity, formula.atom.args.length)
                const example = atomSource(formula.atom)
                if (use.examples.length < 2 && !use.examples.includes(example)) use.examples.push(example)
                uses.set(formula.atom.relation, use)
                break
            }
            case "and":
            case "or":
                formula.formulas.forEach(walk)
                break
            case "neg":
                walk(formula.formula)
                break
            case "deontic":
                walk(formula.deontic.content)
                break
        }
    }
    for (const norm of base.norms) {
        walk(norm.condition)
        walk(norm.deontic.content)
    }
    return [...uses.values()]
}
