// The reference oracle: the semantics the other backends are differential-tested against, in
// plain TypeScript and over the IR alone.
//
// It reads a RuleBase as a finite defeasible theory: constitutive norms derive facts to a
// fixpoint; a prescriptive norm applies when its condition, after grounding its variables over
// the active domain, is true; every applicable instance is an argument, and an Override is an
// attack from each instance of the over-norm to each instance of the under-norm (a team, when
// several attack the same instance). Arguments are labeled by the grounded semantics:
// IN when every attacker is OUT, OUT when some attacker is IN, otherwise UNDECIDED.
//
// The ambiguity option chooses what a cycle does: `propagating` (the default) leaves both sides
// UNDECIDED; `blocking` lets an attacker that is itself attacked count no attack, so the cycle
// proves both. Both are the oracle's operational reading of the option, not the final word of
// the specification: the backends must agree with whatever this reference decides.
//
// Three-valued facts: an atom is true when a fact states it, false when its relation is closed
// and nothing does, unknown when the relation is open (Scenario.open) and nothing does. Strong
// negation inverts; negation as failure reads false as true; a deontic operator in a condition
// is unknown (a norm is not a fact).
//
// What it does not do, and says so in its answers: no proof trees beyond the winning instances,
// no full abduction (only the unknown atoms of a condition), no arithmetic beyond add,
// subtract, multiply and divide on numeric Data.

import type { Atom, Capabilities, Evaluation, EvaluatorOptions, Formula, MissingFact, Norm, NormVerdict, Outcome, RuleBase, Scenario, Term } from "./types"
import { activeDomain, atomKey, substitute, substituteTerm, termKey, variablesOf } from "./terms"

// A relation or function's own name in an IRI: the last segment after # or /.
const iriName = (iri: string): string => iri.replace(/^.*[#/]/, "")

export const CAPABILITIES: Capabilities = {
    proofTrees: true,
    whyNot: true,
    abduction: true,
    numericConstraints: true,
    strongNegation: true,
    negationAsFailure: true,
    teamDefeat: true,
    ambiguity: "configurable",
}

type Truth = "true" | "false" | "unknown"

const MAX_BINDINGS = 5000
const MAX_ROUNDS = 20

export function evaluate(base: RuleBase, scenario: Scenario, options: EvaluatorOptions = {}): Evaluation {
    const open = new Set(scenario.open ?? [])
    const facts = new Map<string, Atom>()
    for (const fact of scenario.facts) facts.set(atomKey(fact), fact)

    const domain = activeDomain(base, scenario)

    // Constitutive norms derive facts to a fixpoint (no defeat among them in this oracle).
    for (let round = 0; round < MAX_ROUNDS; round++) {
        let added = 0
        for (const norm of base.norms.filter((candidate) => candidate.deontic.modality === "Constitutive")) {
            for (const binding of bindings(norm, domain)) {
                if (truth(substitute(norm.condition, binding), facts, open) !== "true") continue
                for (const atom of atomsOf(substitute(norm.deontic.content, binding))) {
                    const grounded = groundAtom(atom)
                    if (grounded && !facts.has(atomKey(grounded))) {
                        facts.set(atomKey(grounded), grounded)
                        added++
                    }
                }
            }
        }
        if (!added) break
    }

    // Every applicable instance, and the attacks an Override draws between them.
    interface Instance {
        id: string
        norm: Norm
        content: Formula
        bearer?: Term
        attackers: string[]
        label: "in" | "out" | "undecided"
    }
    const instances: Instance[] = []
    const evaluations = new Map<string, Truth[]>()
    for (const norm of base.norms) {
        if (norm.deontic.modality === "Constitutive") continue
        const truths: Truth[] = []
        for (const binding of bindings(norm, domain)) {
            const condition = truth(substitute(norm.condition, binding), facts, open)
            truths.push(condition)
            if (condition !== "true") continue
            instances.push({
                id: `${norm.id}#${instances.length + 1}`,
                norm,
                content: substitute(norm.deontic.content, binding),
                bearer: norm.deontic.bearer ? substituteTerm(norm.deontic.bearer, binding) : undefined,
                attackers: [],
                label: "undecided",
            })
        }
        evaluations.set(norm.id, truths)
    }

    for (const override of base.overrides) {
        const attacking = instances.filter((instance) => instance.norm.id === override.over)
        const attacked = instances.filter((instance) => instance.norm.id === override.under && instance.norm.strength !== "strict")
        for (const over of attacking) for (const under of attacked) under.attackers.push(over.id)
    }

    const byId = new Map(instances.map((instance) => [instance.id, instance]))
    if (options.ambiguity === "blocking") {
        // An attacker that is itself attacked counts no attack: the cycle blocks instead of
        // propagating, so both sides of a mutual override stand.
        for (const instance of instances) {
            const effective = instance.attackers.filter((id) => (byId.get(id)?.attackers.length ?? 0) === 0)
            instance.label = effective.length ? "out" : "in"
        }
    } else {
        let changed = true
        while (changed) {
            changed = false
            for (const instance of instances) {
                if (instance.label !== "undecided") continue
                if (instance.attackers.some((id) => byId.get(id)?.label === "in")) {
                    instance.label = "out"
                    changed = true
                } else if (instance.attackers.every((id) => byId.get(id)?.label === "out")) {
                    instance.label = "in"
                    changed = true
                }
            }
        }
    }

    // One verdict per norm: proved when an instance survives, refuted when none can, unknown
    // otherwise (an undecided instance, or a condition that is not yet decided).
    const verdicts: NormVerdict[] = []
    const missing: MissingFact[] = []
    for (const norm of base.norms) {
        if (norm.deontic.modality === "Constitutive") continue
        const own = instances.filter((instance) => instance.norm.id === norm.id)
        const truths = evaluations.get(norm.id) ?? []
        let outcome: Outcome
        if (own.some((instance) => instance.label === "in")) outcome = "proved"
        else if (!own.length) outcome = truths.includes("unknown") ? "unknown" : "refuted"
        else if (own.every((instance) => instance.label === "out")) outcome = "refuted"
        else outcome = "unknown"

        const winning = own.filter((instance) => instance.label === "in")
        verdicts.push({
            norm: norm.id,
            modality: norm.deontic.modality,
            bearer: winning[0]?.bearer ?? norm.deontic.bearer,
            content: winning[0]?.content ?? norm.deontic.content,
            outcome,
            justification: {
                rules: [norm.id, ...own.filter((instance) => instance.label === "out").flatMap((instance) => instance.attackers)],
                overrides: base.overrides.filter((override) => override.under === norm.id).map((override) => `${override.over}->${override.under}`),
                sources: norm.sources,
            },
        })

        if (outcome !== "proved") {
            for (const binding of bindings(norm, domain)) {
                const condition = substitute(norm.condition, binding)
                if (truth(condition, facts, open) !== "unknown") continue
                for (const atom of unknownAtoms(condition, facts, open).slice(0, 3)) {
                    missing.push({ atom, changes: norm.id })
                }
            }
        }
    }

    return { backend: "oracle", asOf: scenario.asOf, norms: verdicts, missing }
}

function bindings(norm: Norm, domain: Term[]): Map<string, Term>[] {
    const names = [...variablesOf(norm)].sort()
    const results: Map<string, Term>[] = []
    const current = new Map<string, Term>()
    const walk = (index: number): void => {
        if (results.length >= MAX_BINDINGS) return
        if (index === names.length) {
            results.push(new Map(current))
            return
        }
        for (const term of domain) {
            current.set(names[index]!, term)
            walk(index + 1)
            if (results.length >= MAX_BINDINGS) break
        }
        current.delete(names[index]!)
    }
    walk(0)
    return results
}

// The three-valued reading of one formula over the facts.
function truth(formula: Formula, facts: Map<string, Atom>, open: Set<string>): Truth {
    switch (formula.kind) {
        case "true":
            return "true"
        case "atom": {
            const atom = evaluateAtom(formula.atom)
            const comparison = compare(atom)
            if (comparison) return comparison
            if (atom.args.some((arg) => arg.kind === "var" || arg.kind === "fun")) return "unknown"
            if (facts.has(atomKey(atom))) return "true"
            return open.has(atom.relation) ? "unknown" : "false"
        }
        case "and": {
            const truths = formula.formulas.map((part) => truth(part, facts, open))
            if (truths.includes("false")) return "false"
            return truths.includes("unknown") ? "unknown" : "true"
        }
        case "or": {
            const truths = formula.formulas.map((part) => truth(part, facts, open))
            if (truths.includes("true")) return "true"
            return truths.includes("unknown") ? "unknown" : "false"
        }
        case "neg": {
            const inner = truth(formula.formula, facts, open)
            if (inner === "unknown") return "unknown"
            return inner === "true" ? "false" : "true"
        }
        case "violation": {
            const violation = facts.has(atomKey({ relation: "violation", args: [{ kind: "ind", text: formula.norm }] }))
            return violation ? "true" : "unknown"
        }
        case "deontic":
            return "unknown"
    }
}

// The ground atoms of a condition that read unknown: the facts a case could add to decide it.
function unknownAtoms(formula: Formula, facts: Map<string, Atom>, open: Set<string>): Atom[] {
    const found: Atom[] = []
    const walk = (part: Formula): void => {
        switch (part.kind) {
            case "atom": {
                const atom = evaluateAtom(part.atom)
                if (!compare(atom) && !atom.args.some((arg) => arg.kind === "var") && !facts.has(atomKey(atom)) && open.has(atom.relation)) found.push(atom)
                break
            }
            case "and":
            case "or":
                part.formulas.forEach(walk)
                break
            case "neg":
                walk(part.formula)
                break
            case "deontic":
                walk(part.deontic.content)
                break
            default:
                break
        }
    }
    walk(formula)
    return found
}

// A ground atom whose function expressions are evaluated, when they can be.
function groundAtom(atom: Atom): Atom | null {
    const args = atom.args.map(evaluateTerm)
    if (args.some((arg) => arg.kind === "var")) return null
    return { relation: atom.relation, args }
}

function evaluateAtom(atom: Atom): Atom {
    return { relation: atom.relation, args: atom.args.map(evaluateTerm) }
}

function evaluateTerm(term: Term): Term {
    if (term.kind !== "fun") return term
    const args = term.args.map(evaluateTerm)
    if (args.some((arg) => arg.kind !== "data")) return { ...term, args }
    const numbers = args.map((arg) => Number((arg as { value: string }).value))
    if (numbers.some((number) => Number.isNaN(number))) return { ...term, args }
    const name = iriName(term.name)
    const value =
        name === "add" ? numbers.reduce((sum, number) => sum + number, 0)
        : name === "subtract" ? numbers.slice(1).reduce((difference, number) => difference - number, numbers[0] ?? 0)
        : name === "multiply" ? numbers.reduce((product, number) => product * number, 1)
        : name === "divide" && numbers[1] ? numbers[0]! / numbers[1]!
        : undefined
    return value === undefined ? { ...term, args } : { kind: "data", type: "number", value: String(value) }
}

const COMPARISONS = new Set(["ge", "gt", "le", "lt", "eq", "between"])

// The comparison built-ins, computed rather than looked up (null for every other relation).
function compare(atom: Atom): Truth | null {
    const name = iriName(atom.relation)
    if (!COMPARISONS.has(name)) return null
    if (atom.args.some((arg) => arg.kind === "var" || arg.kind === "fun")) return "unknown"
    if (name === "eq") {
        if (!atom.args[0] || !atom.args[1]) return "unknown"
        return termKey(atom.args[0]) === termKey(atom.args[1]) ? "true" : "false"
    }
    const numbers = atom.args.map(numberOf)
    if (numbers.some((number) => number === undefined)) return "unknown"
    const [first, second, third] = numbers as number[]
    switch (name) {
        case "ge":
            return first! >= second! ? "true" : "false"
        case "gt":
            return first! > second! ? "true" : "false"
        case "le":
            return first! <= second! ? "true" : "false"
        case "lt":
            return first! < second! ? "true" : "false"
        case "between":
            return third !== undefined && first! >= second! && first! <= third ? "true" : "false"
        default:
            return null
    }
}

function numberOf(term: Term): number | undefined {
    if (term.kind !== "data") return undefined
    const number = Number(term.value)
    return Number.isNaN(number) ? undefined : number
}

function atomsOf(formula: Formula): Atom[] {
    switch (formula.kind) {
        case "atom":
            return [formula.atom]
        case "and":
            return formula.formulas.flatMap(atomsOf)
        default:
            return []
    }
}

