// The IR's shared walks: variables, substitution, keys and the active domain. Every backend
// grounds, substitutes and keys terms the same way, so the definitions live once here and the
// oracle and the compilers agree by construction.

import type { Atom, Formula, Norm, RuleBase, Scenario, Term } from "./types"

export function atomKey(atom: Atom): string {
    return `${atom.relation}(${atom.args.map(termKey).join(",")})`
}

export function termKey(term: Term): string {
    switch (term.kind) {
        case "var":
            return `?${term.name}`
        case "ind":
            return term.iri ? `i:${term.iri}` : `s:${term.text ?? ""}`
        case "data":
            return `d:${term.type}:${term.value}`
        case "fun":
            return `f:${term.name}(${term.args.map(termKey).join(",")})`
    }
}

export function variablesOf(norm: Norm): Set<string> {
    const names = new Set<string>()
    const term = (value: Term): void => {
        if (value.kind === "var") names.add(value.name)
        else if (value.kind === "fun") value.args.forEach(term)
    }
    const formula = (value: Formula): void => {
        switch (value.kind) {
            case "atom":
                value.atom.args.forEach(term)
                break
            case "and":
            case "or":
                value.formulas.forEach(formula)
                break
            case "neg":
                formula(value.formula)
                break
            case "deontic":
                if (value.deontic.bearer) term(value.deontic.bearer)
                value.deontic.auxiliary?.forEach(term)
                formula(value.deontic.content)
                break
            default:
                break
        }
    }
    if (norm.deontic.bearer) term(norm.deontic.bearer)
    norm.deontic.auxiliary?.forEach(term)
    formula(norm.condition)
    formula(norm.deontic.content)
    return names
}

export function substitute(formula: Formula, binding: Map<string, Term>): Formula {
    switch (formula.kind) {
        case "atom":
            return { kind: "atom", atom: { relation: formula.atom.relation, args: formula.atom.args.map((arg) => substituteTerm(arg, binding)) } }
        case "and":
        case "or":
            return { ...formula, formulas: formula.formulas.map((part) => substitute(part, binding)) }
        case "neg":
            return { ...formula, formula: substitute(formula.formula, binding) }
        case "deontic":
            return {
                kind: "deontic",
                deontic: {
                    ...formula.deontic,
                    bearer: formula.deontic.bearer ? substituteTerm(formula.deontic.bearer, binding) : undefined,
                    auxiliary: formula.deontic.auxiliary?.map((term) => substituteTerm(term, binding)),
                    content: substitute(formula.deontic.content, binding),
                },
            }
        default:
            return formula
    }
}

export function substituteTerm(term: Term, binding: Map<string, Term>): Term {
    if (term.kind === "var") return binding.get(term.name) ?? term
    if (term.kind === "fun") return { ...term, args: term.args.map((arg) => substituteTerm(arg, binding)) }
    return term
}

// The active domain: every ground term the facts and the norms mention (variables excepted).
export function activeDomain(base: RuleBase, scenario: Scenario): Term[] {
    const terms = new Map<string, Term>()
    const add = (term: Term): void => {
        if (term.kind === "var") return
        if (term.kind === "fun") {
            term.args.forEach(add)
            return
        }
        terms.set(termKey(term), term)
    }
    const addFormula = (formula: Formula): void => {
        switch (formula.kind) {
            case "atom":
                formula.atom.args.forEach(add)
                break
            case "and":
            case "or":
                formula.formulas.forEach(addFormula)
                break
            case "neg":
                addFormula(formula.formula)
                break
            case "deontic":
                if (formula.deontic.bearer) add(formula.deontic.bearer)
                formula.deontic.auxiliary?.forEach(add)
                addFormula(formula.deontic.content)
                break
            default:
                break
        }
    }
    for (const fact of scenario.facts) fact.args.forEach(add)
    for (const norm of base.norms) {
        if (norm.deontic.bearer) add(norm.deontic.bearer)
        norm.deontic.auxiliary?.forEach(add)
        addFormula(norm.condition)
        addFormula(norm.deontic.content)
    }
    return [...terms.values()]
}
