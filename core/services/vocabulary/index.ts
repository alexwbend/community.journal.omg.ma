// The vocabulary registry's pure half: resolving an atom's IRI to its term, checking one use
// against the term's signature, linting a name, and validating the registry itself.
//
// The registry is the only minter of relation names (the decision of 2026-12-10). A conversion
// may still write an IRI the registry does not hold: that use is a *proposal* for the review
// gate in the backoffice, not a failure, until the registry is `closed`. What always fails is a
// use that resolves but contradicts its term — the wrong arity, the wrong kind of argument.
//
// Pure: the only file this reads is the shipped artifact beside it (`load`), never the
// database, storage or network.

import { readFileSync } from "node:fs"
import { BASE_KINDS, type Term, type Vocabulary } from "./types"

export type * from "./types"

// The namespace the registry mints under: journal.omg.ma's ontology vocabulary.
export const NAMESPACE = "https://journal.omg.ma/ontology/vocab#"

// A term's local name in an IRI, whichever prefix is used: the last segment after # or /, or
// after the colon of a CURIE (`:rel1` → rel1, `lrmlv:Defeasible` → Defeasible).
export function localName(iri: string): string {
    const tail = iri.replace(/^.*[#/]/, "")
    return tail.includes(":") ? tail.slice(tail.lastIndexOf(":") + 1) : tail
}

// The IRI a term is minted as.
export function canonical(term: Term, vocabulary: Vocabulary): string {
    return `${vocabulary.namespace}${term.id}`
}

// The term an IRI names, if the registry holds it: the canonical IRI, any IRI under a namespace
// the vocabulary declares as its earlier home, or one of the term's own aliases (which may
// predate a rename, so their local name need not be the term's). An IRI from an unrelated
// namespace never resolves by coincidence of local name.
export function resolve(vocabulary: Vocabulary, iri: string): Term | undefined {
    const term = vocabulary.terms.find((candidate) => candidate.id === localName(iri))
    if (term) {
        if (iri === canonical(term, vocabulary)) return term
        if (vocabulary.aliases?.some((alias) => iri.startsWith(alias))) return term
        if (term.aliases?.includes(iri)) return term
    }
    return vocabulary.terms.find((candidate) => candidate.aliases?.includes(iri))
}

// Whether a term accepts an atom's argument kinds, in order: null when it does, the finding
// when it does not. `any` is the unknown kind (a variable, an individual the registry does not
// classify) and always passes; only a known contradiction fails. The last kind repeats on a
// variadic signature (sets and lists are one argument, not a predicate per count). A named term
// stands where its kind is declared: DelegateForSignature is a `role`.
export function accepts(term: Term, args: string[], vocabulary?: Vocabulary): string | null {
    if (term.kind !== "relation") return `${term.id} is a ${term.kind}, not a predicate`
    if (!term.signature) return `${term.id} declares no signature`
    const declared = term.signature.args
    if (!declared.length) return `${term.id} declares an empty signature`
    const arity = term.signature.variadic ? args.length >= declared.length : args.length === declared.length
    if (!arity) return `${term.id} takes ${term.signature.variadic ? "at least " : ""}${declared.length} argument(s), the atom gives ${args.length}`
    for (const [index, actual] of args.entries()) {
        const expected = declared[Math.min(index, declared.length - 1)]!
        if (expected !== "any" && actual !== "any" && !agrees(expected, actual, vocabulary)) {
            return `${term.id} argument ${index + 1} is ${expected}, the atom gives ${actual}`
        }
    }
    return null
}

// Whether an argument's actual kind satisfies the declared one: the same name, or a named term
// whose kind is the declared base kind (DelegateForSignature where `role` is declared).
function agrees(expected: string, actual: string, vocabulary?: Vocabulary): boolean {
    if (expected === actual) return true
    const named = vocabulary?.terms.find((candidate) => candidate.id === actual)
    if (named && named.kind === expected) return true
    const declared = vocabulary?.terms.find((candidate) => candidate.id === expected)
    return Boolean(declared && declared.kind === actual)
}

// The comparison words that mean a value lives inside a predicate name.
const COMPARISON = /(Exceed|AtLeast|AtMost|Below|Above|Greater|Less|MoreThan|FewerThan|Between|Equals)/
// The unit words that mean a unit lives inside a predicate name.
const UNIT = /(Month|Year|Day|Hour|Dirham|Percent)/

// What a name may not carry, whatever the term: values, units and comparators belong in the
// atom's arguments, where the evaluator can compute with them (annualRevenue(u, n) + ge(n, …),
// never annualRevenuesExceed). Empty for a clean name.
export function lintName(id: string): string[] {
    const findings: string[] = []
    if (!/^[A-Za-z]+$/.test(id)) findings.push("is not letters only: values, units and punctuation belong in arguments")
    if (COMPARISON.test(id)) findings.push("encodes a comparison: name the quantity and compare with ge/gt/le/lt/between")
    else if (UNIT.test(id)) findings.push("carries a unit: the argument's type carries it")
    return findings
}

// The registry's own findings: empty when it is well-formed. A shared term must be complete
// (three labels, a definition), a deprecated one must point at its replacement, and every
// signature must name base kinds or terms the registry holds.
export function validate(vocabulary: Vocabulary): string[] {
    const findings: string[] = []
    if (!/[#/]$/.test(vocabulary.namespace)) findings.push(`namespace ${vocabulary.namespace} must end with # or /`)
    for (const alias of vocabulary.aliases ?? []) {
        if (!/[#/]$/.test(alias)) findings.push(`alias namespace ${alias} must end with # or /`)
    }

    const ids = new Set(vocabulary.terms.map((term) => term.id))
    const seen = new Set<string>()
    const aliases = new Map<string, string>()

    for (const term of vocabulary.terms) {
        if (seen.has(term.id)) findings.push(`duplicate term ${term.id}`)
        seen.add(term.id)

        for (const finding of lintName(term.id)) findings.push(`${term.id} ${finding}`)

        if (!term.labels.ar && !term.labels.fr && !term.labels.en) findings.push(`${term.id} has no label`)
        if (term.status === "shared" && !(term.labels.ar && term.labels.fr && term.labels.en)) {
            findings.push(`${term.id} is shared but lacks one of ar/fr/en`)
        }
        if (!term.definition.trim()) findings.push(`${term.id} has no definition`)

        if (term.status === "deprecated" && !term.replacedBy) findings.push(`${term.id} is deprecated without replacedBy`)
        if (term.replacedBy && !ids.has(term.replacedBy)) findings.push(`${term.id} is replaced by unknown ${term.replacedBy}`)

        if (term.kind === "relation" && !term.signature) findings.push(`${term.id} is a relation without a signature`)
        if (term.signature) {
            if (!term.signature.args.length) findings.push(`${term.id} has an empty signature`)
            for (const arg of term.signature.args) {
                if (!(BASE_KINDS as readonly string[]).includes(arg) && !ids.has(arg)) {
                    findings.push(`${term.id} argument type ${arg} is neither a base kind nor a term`)
                }
            }
        }

        for (const alias of term.aliases ?? []) {
            const owner = aliases.get(alias)
            if (owner) findings.push(`alias ${alias} is claimed by ${owner} and ${term.id}`)
            aliases.set(alias, term.id)
        }

        for (const definition of term.definedBy ?? []) {
            if (!definition.act) findings.push(`${term.id} has a definition without an act`)
            for (const date of [definition.from, definition.to]) {
                if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) findings.push(`${term.id} definition date ${date} is not ISO`)
            }
            if (definition.from && definition.to && definition.from > definition.to) {
                findings.push(`${term.id} definition starts after it ends`)
            }
        }
    }
    return findings
}

// One atom's relation use: its IRI and the kind of each argument, in order.
export interface Use {
    iri: string
    args: string[]
}

export interface UseFinding {
    iri: string
    term: string
    findings: string[]
}

export interface UseCheck {
    uses: number
    resolved: number
    unresolved: string[] // not in the registry: proposals for the review gate
    mismatched: UseFinding[] // in the registry, but the atom contradicts the term
    unnamed: UseFinding[] // the name carries a value, unit or comparator
}

// Every use checked once: duplicates of the same IRI collapse into one entry per kind of
// finding, so a proposal list is short enough to review.
export function checkUses(vocabulary: Vocabulary, uses: Use[]): UseCheck {
    const unresolved = new Set<string>()
    const mismatched = new Map<string, UseFinding>()
    const unnamed = new Map<string, UseFinding>()
    let resolved = 0

    for (const use of uses) {
        const term = resolve(vocabulary, use.iri)
        const lint = lintName(localName(use.iri))
        if (lint.length) {
            const entry = unnamed.get(use.iri) ?? { iri: use.iri, term: term?.id ?? localName(use.iri), findings: [] }
            for (const finding of lint) if (!entry.findings.includes(finding)) entry.findings.push(finding)
            unnamed.set(use.iri, entry)
        }
        if (!term) {
            unresolved.add(use.iri)
            continue
        }
        resolved++
        const finding = accepts(term, use.args, vocabulary)
        if (finding) {
            const entry = mismatched.get(use.iri) ?? { iri: use.iri, term: term.id, findings: [] }
            if (!entry.findings.includes(finding)) entry.findings.push(finding)
            mismatched.set(use.iri, entry)
        }
    }

    return {
        uses: uses.length,
        resolved,
        unresolved: [...unresolved],
        mismatched: [...mismatched.values()],
        unnamed: [...unnamed.values()],
    }
}

// The shipped artifact: the seed the gate and the conversion read until the registry lives in
// the database. A path may be given for a release under review.
export function load(path: URL | string = new URL("./vocabulary.json", import.meta.url)): Vocabulary {
    return JSON.parse(readFileSync(path, "utf8")) as Vocabulary
}
