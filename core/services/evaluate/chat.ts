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

// A relation IRI as words: annualRevenuesAtLeast reads "annual revenues at least". Until the
// vocabulary registry carries labels, the name is the label.
export function relationWords(iri: string): string {
    return local(iri)
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .toLowerCase()
        .trim()
}

// A relation's words with its arguments: "annual revenues at least (acme, 500000 MAD)".
function phrase(words: string, args: readonly string[]): string {
    return args.length ? `${words} (${args.join(", ")})` : words
}

export function atomText(atom: Atom): string {
    return phrase(relationWords(atom.relation), atom.args.map(termText))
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
    return phrase(relationWords(atom.relation), args)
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

// A verdict's statement in words: the content with its arguments when a ground instance decided
// it, the subject it is about otherwise.
function contentText(verdict: NormVerdict): string {
    return verdict.outcome === "proved" ? formulaText(verdict.content) : heads(verdict.content).map(relationWords).join(", ")
}

// The why of a verdict, as kinds and items: a proved one stands on the facts that held, a
// refuted one on the override that won or the conditions that were not met, an undecided one on
// what would decide it.
function reasons(verdict: NormVerdict, missing: readonly MissingFact[]): EvaluationWhy[] {
    if (verdict.outcome === "proved") {
        const held = distinct(proofAtoms(verdict.justification.proof ?? []).filter((atom) => !atom.negative))
        return held.length ? [{ kind: "because", items: held.map(proofAtomText) }] : []
    }
    if (verdict.outcome === "refuted") {
        const overridden = [...new Set(verdict.justification.overrides.map((edge) => edge.split("->")[0]!))]
        if (overridden.length) return [{ kind: "overridden", items: overridden }]
        const failed = distinct(proofAtoms(verdict.justification.proof ?? []).filter((atom) => atom.negative))
        return failed.length ? [{ kind: "not-met", items: failed.map(proofAtomText) }] : []
    }
    const deciding = [...new Set(missing.filter((fact) => fact.changes === verdict.norm).map((fact) => atomText(fact.atom)))]
    return deciding.length ? [{ kind: "needs", items: deciding }] : []
}

export interface EvaluationContext {
    title?: string | null
    date?: string | null
}

// The evaluation as data: what a verdict is about, what happened to it, and why - in the act's
// own terms, never the solver's internal names. The window renders it (labels are the UI's to
// localize); the English text below is its flattening, what the message stores.
export interface EvaluationSource {
    id: string // the eId, "#art_1"
    text: string // "art 1"
}

export type WhyKind = "because" | "not-met" | "overridden" | "needs"

export interface EvaluationWhy {
    kind: WhyKind
    items: string[]
}

export interface EvaluationVerdict {
    norm: string
    modality: string
    content: string
    sources: EvaluationSource[]
    why: EvaluationWhy[]
}

export interface EvaluationGroup {
    outcome: NormVerdict["outcome"]
    items: EvaluationVerdict[]
}

export interface EvaluationView {
    act: ActRef
    title: string | null
    date: string | null
    asOf?: string
    backend: string
    groups: EvaluationGroup[]
    notes: string[]
}

const OUTCOMES: NormVerdict["outcome"][] = ["proved", "refuted", "unknown"]

export function evaluationView(act: ActRef, evaluation: Evaluation, findings: readonly string[] = [], context: EvaluationContext = {}): EvaluationView {
    return {
        act,
        title: context.title ?? null,
        date: context.date ?? null,
        ...(evaluation.asOf ? { asOf: evaluation.asOf } : {}),
        backend: evaluation.backend,
        groups: OUTCOMES.map((outcome) => ({
            outcome,
            items: evaluation.norms
                .filter((verdict) => verdict.outcome === outcome)
                .map((verdict) => ({
                    norm: verdict.norm,
                    modality: verdict.modality,
                    content: contentText(verdict),
                    sources: verdict.justification.sources.map((source) => ({ id: source, text: sourceText(source) })),
                    why: reasons(verdict, evaluation.missing),
                })),
        })).filter((group) => group.items.length > 0),
        notes: [...findings],
    }
}

const HEADINGS: Record<NormVerdict["outcome"], string> = {
    proved: "What applies",
    refuted: "What does not apply",
    unknown: "Undecided",
}

const WHY_LABELS: Record<WhyKind, string> = {
    because: "because",
    "not-met": "not met",
    overridden: "overridden by",
    needs: "would be decided by",
}

// The English flattening of a view: the message's canonical text, and what a reader without the
// window sees.
export function evaluationText(view: EvaluationView): string {
    const lines: string[] = []
    const where = `Act ${view.act.language}/${view.act.number}/${view.act.position}`
    lines.push(view.title ? `${where} - ${view.title}` : where)
    if (view.date) lines.push(`Published ${view.date}.`)
    const backend = view.backend === "scasp" ? "s(CASP)" : view.backend
    lines.push(`Decided by the ${backend} engine${view.asOf ? `, as of ${view.asOf}` : ""}.`)

    if (view.groups.length === 0) {
        lines.push("")
        lines.push("This companion states no statements the evaluator can decide.")
    }
    for (const group of view.groups) {
        lines.push("")
        lines.push(`${HEADINGS[group.outcome]} (${group.items.length}):`)
        for (const item of group.items) {
            const sources = item.sources.map((source) => source.text)
            lines.push(`  ${item.norm}  [${item.modality.toLowerCase()}] ${item.content || "the statement"}${sources.length ? ` - ${sources.join("; ")}` : ""}`)
            for (const why of item.why) {
                if (why.items.length) lines.push(`      ${WHY_LABELS[why.kind]}: ${why.items.join("; ")}`)
            }
        }
    }

    if (view.notes.length) {
        lines.push("")
        lines.push("Notes - what the companion states that this reading could not carry:")
        for (const note of view.notes) lines.push(`  - ${note}`)
    }
    return lines.join("\n")
}

// The evaluation as the professional reads it: the act, then what applies, what does not, and
// what stays undecided - each statement with its article and its why, never the solver's
// internal names.
export function renderEvaluation(act: ActRef, evaluation: Evaluation, findings: readonly string[] = [], context: EvaluationContext = {}): string {
    return evaluationText(evaluationView(act, evaluation, findings, context))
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
