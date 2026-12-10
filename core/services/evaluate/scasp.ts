// The s(CASP) backend: a pure compiler from the rule IR to an s(CASP) program, and the
// lifecycle that runs it and reads its answers back.
//
// The encoding is the double-predicate one. Every relation R has a true predicate t_R and a
// false predicate f_R (the latter only when R is closed-world), so a condition is compiled
// twice - once for "definitely true", once for "definitely false" - and a goal that is
// neither is unknown, which is exactly the three-valued reading the reference oracle defines.
// Norms are arguments in the argumentation sense:
//
//   applies_N(V)   :- <condition true>
//   f_applies_N(V) :- <condition false>
//   holds_N(V)     :- applies_N(V), not defeated_N(V).
//   -holds_N(V)    :- defeated_N(V).
//   -holds_N(V)    :- f_applies_N(V).
//   defeated_N(V)  :- applies_N(V), holds_M(...).        % one clause per Override M -> N
//
// A norm is proved when holds_N has an answer, refuted when -holds_N has one and holds_N has
// none, and unknown otherwise (a cycle answers both; an open condition answers neither).
// Strict norms get no defeated clause; a defeater attacks like any other statement.
//
// s(CASP) programs are normal logic programs - no disjunction in a body - so a formula's
// disjunctions are expanded into alternative clauses before they are written (goalAlternatives).
//
// The runner consults the program in SWI-Prolog (driver.pl), asks one meta-query
// `query(N, Polarity, Vars)` and maps the answers back to the IR. What the backend does not
// carry is said in the generated program's comments, never silently dropped.

import { execFile, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { activeDomain, substitute, substituteTerm, termKey, variablesOf } from "./terms"
import type { Atom, Capabilities, Evaluation, EvaluatorOptions, Formula, MissingFact, Norm, NormVerdict, Outcome, RuleBase, Scenario, Term } from "./types"

export const CAPABILITIES: Capabilities = {
    proofTrees: true,
    whyNot: true, // -holds_N is the why-not: the refuted side of a norm
    abduction: true, // the missing atoms of an unknown condition
    numericConstraints: true, // CLP(Q) constraints over numeric data
    strongNegation: true, // a neg formula swaps the true and false goals
    negationAsFailure: true, // not defeated_N is the defeat test
    teamDefeat: true, // one holds_M defeats every instance of N
    ambiguity: "configurable",
}

export interface ScaspProgram {
    source: string // the Prolog text the driver consults
    norms: Map<string, string> // Prolog norm name (n_ps_1) -> IR norm id (ps-1)
    individuals: Map<string, Term> // Prolog atom text -> the IR individual it writes
    relations: Map<string, string> // true predicate name -> relation IRI
}

const COMPARISONS = new Set(["ge", "gt", "le", "lt", "eq", "between"])
const ARITHMETIC = new Set(["add", "subtract", "multiply", "divide"])
const NUMERIC_TYPE = /int|number|decimal|double|float/i
const MAX_VARIABLES = 3 // groundings beyond this product are not enumerated
const MAX_GROUNDING = 20000

const localName = (iri: string): string => iri.replace(/^.*[#/]/, "")
const mangle = (text: string, fallback: string): string =>
    text.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || fallback
const quote = (text: string): string => (/^[a-z][A-Za-z0-9_]*$/.test(text) ? text : `'${text.replace(/'/g, "''")}'`)

const isNumericData = (term: Term): boolean =>
    term.kind === "data" && NUMERIC_TYPE.test(term.type) && /^-?\d+(\.\d+)?$/.test(term.value)

// A predicate applied to its arguments - a bare atom when there are none, because Prolog has
// no zero-arity compounds (`r_x_0()` is a syntax error).
const application = (name: string, args: string): string => (args ? `${name}(${args})` : name)

// A goal before it is written: s(CASP) wants clauses, so conjunction and disjunction are kept
// as a tree and expanded into alternative bodies only when the clause is emitted.
type Goal = { kind: "and" | "or"; goals: Goal[] } | { kind: "atom"; text: string } | { kind: "true" } | { kind: "fail" }

const atomGoalText = (text: string): Goal => ({ kind: "atom", text })
const TRUE: Goal = { kind: "true" }
const FAIL: Goal = { kind: "fail" }
const conjunction = (goals: Goal[]): Goal => (goals.length === 1 ? goals[0]! : { kind: "and", goals })
const disjunction = (goals: Goal[]): Goal => (goals.length === 1 ? goals[0]! : { kind: "or", goals })

// The bodies of one goal as a normal program: a list of conjunctions of atoms.
function goalAlternatives(goal: Goal): string[][] {
    switch (goal.kind) {
        case "atom":
            return [[goal.text]]
        case "true":
            return [[]]
        case "fail":
            return []
        case "or":
            return goal.goals.flatMap(goalAlternatives)
        case "and": {
            let alternatives: string[][] = [[]]
            for (const child of goal.goals) {
                const next: string[][] = []
                for (const prefix of alternatives) for (const suffix of goalAlternatives(child)) next.push([...prefix, ...suffix])
                alternatives = next
            }
            return alternatives
        }
    }
}

export function compile(base: RuleBase, scenario: Scenario, options: EvaluatorOptions = {}): ScaspProgram {
    const open = new Set(scenario.open ?? [])
    const blocking = options.ambiguity === "blocking"
    const body: string[] = [] // clauses, in the order they are written
    const head: string[] = [] // the file's leading comments and domain facts

    const comment = (text: string): void => {
        body.push(`% ${text}`)
    }
    const clause = (text: string): void => {
        body.push(`${text}.`)
    }
    // One clause per alternative body: `head :- a, b` for each conjunction the goal allows.
    const rule = (head: string, goal: Goal): void => {
        const alternatives = goalAlternatives(goal)
        if (!alternatives.length) {
            clause(`${head} :- fail`)
            return
        }
        for (const alternative of alternatives) clause(`${head} :- ${alternative.join(", ") || "true"}`)
    }

    // --- names -------------------------------------------------------------------------
    const norms = new Map<string, string>() // Prolog name -> IR id
    const normName = new Map<string, string>() // IR id -> Prolog name
    const usedNorm = new Map<string, number>()
    for (const norm of base.norms) {
        const clean = `n_${mangle(norm.id, "norm")}`
        const count = usedNorm.get(clean) ?? 0
        usedNorm.set(clean, count + 1)
        const name = count ? `${clean}_${count + 1}` : clean
        normName.set(norm.id, name)
        norms.set(name, norm.id)
    }

    const relations = new Map<string, string>() // "relation@arity" -> true predicate
    const relationIri = new Map<string, string>() // true predicate -> relation IRI
    const usedRelation = new Map<string, number>()
    const relationOf = (relation: string, arity: number): string => {
        const key = `${relation}@${arity}`
        const existing = relations.get(key)
        if (existing) return existing
        const clean = `r_${mangle(localName(relation), "rel")}_${arity}`
        const count = usedRelation.get(clean) ?? 0
        usedRelation.set(clean, count + 1)
        const name = count ? `${clean}_${count + 1}` : clean
        relations.set(key, name)
        relationIri.set(name, relation)
        return name
    }
    const definedTrue = new Set<string>() // relation predicates with at least one clause

    const individuals = new Map<string, Term>()
    const termSource = (term: Term, vars?: Map<string, string>): string => {
        switch (term.kind) {
            case "var":
                return vars?.get(term.name) ?? `V_${mangle(term.name, "v")}`
            case "ind": {
                const text = term.iri ?? term.text ?? ""
                if (!individuals.has(text)) individuals.set(text, term)
                return quote(text)
            }
            case "data":
                return isNumericData(term) ? term.value : `lit(${quote(term.type)}, ${quote(term.value)})`
            case "fun": {
                const name = localName(term.name)
                if (ARITHMETIC.has(name)) {
                    const parts = term.args.map((arg) => termSource(arg, vars))
                    const operator = name === "add" ? " + " : name === "subtract" ? " - " : name === "multiply" ? " * " : " / "
                    return `(${parts.join(operator) || "0"})`
                }
                const args = term.args.map((arg) => `, ${termSource(arg, vars)}`).join("")
                return `fun(${quote(term.name)}${args})`
            }
        }
    }

    // --- formulas ----------------------------------------------------------------------
    const comparisonGoal = (name: string, args: Term[], vars: Map<string, string>, negated: boolean): Goal => {
        const [first, second, third] = args.map((arg) => termSource(arg, vars))
        const numeric = args.every((arg) => arg.kind === "var" || arg.kind === "fun" || isNumericData(arg))
        if (!first || !second) return negated ? TRUE : FAIL
        if (!numeric) return name === "eq" ? atomGoalText(negated ? `${first} \\= ${second}` : `${first} = ${second}`) : negated ? TRUE : FAIL
        switch (name) {
            case "ge":
                return atomGoalText(negated ? `${first} #< ${second}` : `${first} #>= ${second}`)
            case "gt":
                return atomGoalText(negated ? `${first} #=< ${second}` : `${first} #> ${second}`)
            case "le":
                return atomGoalText(negated ? `${first} #> ${second}` : `${first} #=< ${second}`)
            case "lt":
                return atomGoalText(negated ? `${first} #>= ${second}` : `${first} #< ${second}`)
            case "eq":
                return atomGoalText(negated ? `${first} #\\= ${second}` : `${first} #= ${second}`)
            case "between":
                if (!third) return negated ? TRUE : FAIL
                return negated ? disjunction([atomGoalText(`${first} #< ${second}`), atomGoalText(`${first} #> ${third}`)]) : conjunction([atomGoalText(`${first} #>= ${second}`), atomGoalText(`${first} #=< ${third}`)])
            default:
                return negated ? TRUE : FAIL
        }
    }

    const atomGoal = (atom: Atom, polarity: "t" | "f", vars: Map<string, string>): Goal => {
        const name = localName(atom.relation)
        if (COMPARISONS.has(name)) return comparisonGoal(name, atom.args, vars, polarity === "f")
        const base = relationOf(atom.relation, atom.args.length)
        const args = atom.args.map((arg) => termSource(arg, vars)).join(", ")
        return atomGoalText(application(`${polarity === "t" ? "" : "f_"}${base}`, args))
    }

    // A formula as a goal, in the polarity asked for: "t" is the formula's truth, "f" its
    // definite falsity (both failing is the unknown third value).
    const formulaGoal = (formula: Formula, polarity: "t" | "f", vars: Map<string, string>): Goal => {
        switch (formula.kind) {
            case "true":
                return polarity === "t" ? TRUE : FAIL
            case "atom":
                return atomGoal(formula.atom, polarity, vars)
            case "and":
            case "or": {
                const parts = formula.formulas.map((part) => formulaGoal(part, polarity, vars))
                const conjunctive = (formula.kind === "and") === (polarity === "t")
                if (!parts.length) return conjunctive ? TRUE : FAIL
                return conjunctive ? conjunction(parts) : disjunction(parts)
            }
            case "neg":
                return formulaGoal(formula.formula, polarity === "t" ? "f" : "t", vars)
            case "deontic":
                return FAIL // a norm is not a fact: unknown, so neither true nor false
            case "violation": {
                const name = `violated_${normName.get(formula.norm) ?? `n_${mangle(formula.norm, "norm")}`}`
                return atomGoalText(polarity === "t" ? name : `not_${name}`)
            }
        }
    }

    // --- norms -------------------------------------------------------------------------
    interface Grounded {
        vars: Map<string, string> // IR variable -> Prolog variable, in the norm's sorted order
        list: string[] // the Prolog variables, in order
        args: string // "(V1, V2)" or ""
        anonymous: string // "(_, _)" or ""
    }
    const grounded = (norm: Norm): Grounded => {
        const vars = new Map<string, string>()
        const used = new Map<string, number>()
        for (const name of [...variablesOf(norm)].sort()) {
            const clean = `V_${mangle(name, "v")}`
            const count = used.get(clean) ?? 0
            used.set(clean, count + 1)
            vars.set(name, count ? `${clean}_${count + 1}` : clean)
        }
        const list = [...vars.values()]
        return {
            vars,
            list,
            args: list.length ? `(${list.join(", ")})` : "",
            anonymous: list.length ? `(${list.map(() => "_").join(", ")})` : "",
        }
    }

    // --- the file ----------------------------------------------------------------------
    head.push(
        `% Generated from ${base.norms.length} statements and ${scenario.facts.length} facts.`,
        `% Backend: s(CASP). Ambiguity: ${blocking ? "blocking" : "propagating"}.`,
        `:- op(900, fy, not).`,
        `:- discontiguous (-)/1.`,
    )
    for (const finding of base.findings) head.push(`% Normalizer finding: ${finding}`)

    // The active domain, for enumerating the groundings of a condition.
    const domain = activeDomain(base, scenario)
    for (const term of domain) head.push(`dom(${termSource(term)}).`)

    // Scenario facts: true, and (for a closed relation) false everywhere else.
    for (const fact of scenario.facts) {
        const relation = relationOf(fact.relation, fact.args.length)
        definedTrue.add(relation)
        clause(application(relation, fact.args.map((arg) => termSource(arg)).join(", ")))
    }

    // Constitutive norms derive facts: each atom of a content is a true clause whose body is
    // the condition's truth.
    for (const norm of base.norms) {
        if (norm.deontic.modality !== "Constitutive") continue
        const { vars } = grounded(norm)
        const condition = formulaGoal(norm.condition, "t", vars)
        const content = norm.deontic.content
        const atoms = content.kind === "atom" ? [content.atom] : content.kind === "and" ? content.formulas.flatMap((part) => (part.kind === "atom" ? [part.atom] : [])) : []
        for (const atom of atoms) {
            const relation = relationOf(atom.relation, atom.args.length)
            definedTrue.add(relation)
            rule(application(relation, atom.args.map((arg) => termSource(arg, vars)).join(", ")), condition)
        }
        if (content.kind !== "atom" && content.kind !== "and") comment(`${norm.id}: constitutive content ${content.kind} is not carried`)
    }

    // Prescriptive norms: applicability, defeat and both verdict polarities.
    const defeatedNorms = new Set<string>() // norms that actually got a defeat clause
    const overrideFacts = new Set<string>() // the override/2 atoms a defeat body can name
    for (const norm of base.norms) {
        if (norm.deontic.modality === "Constitutive") continue
        const name = normName.get(norm.id)!
        const own = grounded(norm)
        const { vars, args } = own
        rule(`applies_${name}${args}`, formulaGoal(norm.condition, "t", vars))
        rule(`f_applies_${name}${args}`, formulaGoal(norm.condition, "f", vars))
        if (norm.strength === "strict") {
            // Strict norms cannot be defeated, so their encoding has no defeat test at all.
            clause(`holds_${name}${args} :- applies_${name}${args}`)
        } else {
            clause(`holds_${name}${args} :- applies_${name}${args}, not defeated_${name}${args}`)
            clause(`-holds_${name}${args} :- defeated_${name}${args}`)
        }
        clause(`-holds_${name}${args} :- f_applies_${name}${args}`)

        for (const override of base.overrides) {
            if (override.under !== norm.id) continue
            const over = base.norms.find((candidate) => candidate.id === override.over)
            const overName = normName.get(override.over)
            if (!over || !overName) {
                comment(`override ${override.over} -> ${override.under} names no statement`)
                continue
            }
            if (over.deontic.modality === "Constitutive") {
                comment(`override ${override.over} -> ${override.under}: a constitutive over-norm is not carried`)
                continue
            }
            if (norm.strength === "strict") continue // strict cannot be overridden
            const attack = atomGoalText(`holds_${overName}${grounded(over).anonymous}`)
            const guard = blocking ? atomGoalText(`not attacked_${overName}`) : TRUE
            // The edge itself is a goal, so an applied override is visible in the model.
            const edge = atomGoalText(`override(${overName}, ${name})`)
            overrideFacts.add(`override(${overName}, ${name})`)
            defeatedNorms.add(name)
            rule(`defeated_${name}${args}`, conjunction([atomGoalText(`applies_${name}${args}`), attack, guard, edge]))
        }
    }

    // The override edges as facts, so a defeat body's `override(Over, Under)` goal can appear
    // in the model and be read back as an applied override.
    for (const fact of overrideFacts) clause(fact)

    // Blocking: an attacker that is itself attacked counts no attack (the same shallow reading
    // the oracle implements; the semantics of the option is not settled yet).
    if (blocking) {
        for (const override of base.overrides) {
            const under = normName.get(override.under)
            const over = base.norms.find((candidate) => candidate.id === override.over)
            if (!under || !over || over.deontic.modality === "Constitutive") continue
            for (const attacker of base.overrides.filter((edge) => edge.under === override.over)) {
                const attackerName = normName.get(attacker.over)
                const attackerNorm = base.norms.find((candidate) => candidate.id === attacker.over)
                if (!attackerName || !attackerNorm) continue
                clause(`attacked_${under} :- applies_${attackerName}${grounded(attackerNorm).anonymous}`)
            }
        }
    }

    // Violation: a referenced norm's content is not satisfied (Obligation: content false,
    // Prohibition: content true); a permission has no violation reading in this version.
    const violations = new Set<string>()
    const collectViolations = (formula: Formula): void => {
        if (formula.kind === "violation") violations.add(formula.norm)
        else if (formula.kind === "and" || formula.kind === "or") formula.formulas.forEach(collectViolations)
        else if (formula.kind === "neg") collectViolations(formula.formula)
        else if (formula.kind === "deontic") collectViolations(formula.deontic.content)
    }
    for (const norm of base.norms) collectViolations(norm.condition)
    const violatedNorms = new Set<string>() // norms that actually got violation clauses
    for (const reference of violations) {
        const target = base.norms.find((norm) => norm.id === reference)
        const name = normName.get(reference)
        if (!target || !name) {
            comment(`violation of ${reference} names no statement`)
            continue
        }
        if (target.deontic.modality === "Constitutive") {
            comment(`violation of ${reference}: a constitutive statement has no violation reading`)
            continue
        }
        const { vars, anonymous } = grounded(target)
        const holds = atomGoalText(`holds_${name}${anonymous}`)
        const violated =
            target.deontic.modality === "Prohibition" ? formulaGoal(target.deontic.content, "t", vars)
            : target.deontic.modality === "Obligation" ? formulaGoal(target.deontic.content, "f", vars)
            : FAIL
        const kept =
            target.deontic.modality === "Prohibition" ? formulaGoal(target.deontic.content, "f", vars)
            : target.deontic.modality === "Obligation" ? formulaGoal(target.deontic.content, "t", vars)
            : TRUE
        rule(`violated_${name}`, conjunction([holds, violated]))
        rule(`not_violated_${name}`, atomGoalText(`f_applies_${name}${anonymous}`))
        rule(`not_violated_${name}`, conjunction([holds, kept]))
        violatedNorms.add(name)
    }

    // --- the meta-query ------------------------------------------------------------------
    const canBeUnknown = (formula: Formula): boolean => {
        switch (formula.kind) {
            case "atom":
                return open.has(formula.atom.relation)
            case "and":
            case "or":
                return formula.formulas.some(canBeUnknown)
            case "neg":
                return canBeUnknown(formula.formula)
            case "deontic":
            case "violation":
                return true
            default:
                return false
        }
    }
    const openAtoms = (formula: Formula, found: Map<string, Atom> = new Map()): Map<string, Atom> => {
        if (formula.kind === "atom") {
            if (open.has(formula.atom.relation)) found.set(`${formula.atom.relation}@${formula.atom.args.length}`, formula.atom)
        } else if (formula.kind === "and" || formula.kind === "or") formula.formulas.forEach((part) => openAtoms(part, found))
        else if (formula.kind === "neg") openAtoms(formula.formula, found)
        else if (formula.kind === "deontic") openAtoms(formula.deontic.content, found)
        return found
    }
    const undefined = new Set<string>() // relations that need a u_ predicate

    for (const norm of base.norms) {
        if (norm.deontic.modality === "Constitutive") continue
        const name = normName.get(norm.id)!
        const own = grounded(norm)
        const { list, args } = own
        const listSource = `[${list.join(", ")}]`
        clause(`query(${name}, holds, ${listSource}) :- holds_${name}${args}`)
        clause(`query(${name}, refuted, ${listSource}) :- -holds_${name}${args}`)
        clause(`query(${name}, applies, ${listSource}) :- applies_${name}${args}`)

        const groundings = list.length === 0 ? 1 : Math.pow(domain.length, list.length)
        if (!canBeUnknown(norm.condition) || list.length > MAX_VARIABLES || groundings > MAX_GROUNDING) continue
        const grounding = list.length ? `grounding_${name}(${list.join(", ")})` : `grounding_${name}`
        if (list.length) clause(`${grounding} :- ${list.map((variable) => `dom(${variable})`).join(", ")}`)
        else clause(grounding)
        const notDecided = `not applies_${name}${args}, not f_applies_${name}${args}`
        clause(`query(${name}, unknown, ${listSource}) :- ${grounding}, ${notDecided}`)
        for (const atom of openAtoms(norm.condition).values()) {
            const base = relationOf(atom.relation, atom.args.length)
            undefined.add(base)
            const atomArgs = atom.args.map((arg) => termSource(arg, own.vars)).join(", ")
            const truth = application(base, atomArgs)
            const encoded = atom.args.length ? truth : `fun(${base})`
            const body = [grounding, notDecided, `u_${truth}`, `Atom = ${encoded}`]
            clause(`query(${name}, missing, [Atom]) :- ${body.join(", ")}`)
        }
    }

    // --- the closed-world assumptions and the fallbacks -----------------------------------
    for (const [key, name] of relations) {
        const relation = relationIri.get(name)!
        const arity = Number(key.slice(key.lastIndexOf("@") + 1))
        const args = Array.from({ length: arity }, (_, index) => `A${index + 1}`).join(", ")
        const anonymous = Array.from({ length: arity }, () => "_").join(", ")
        if (!open.has(relation)) clause(`f_${name}${args ? `(${args})` : ""} :- not ${application(name, args)}`)
        if (!definedTrue.has(name)) clause(`${application(name, anonymous)} :- fail`)
    }
    for (const [key, base] of relations) {
        if (!undefined.has(base)) continue
        const relation = relationIri.get(base)!
        const arity = Number(key.slice(key.lastIndexOf("@") + 1))
        const args = Array.from({ length: arity }, (_, index) => `A${index + 1}`).join(", ")
        clause(
            open.has(relation)
                ? `u_${base}${args ? `(${args})` : ""} :- not ${application(base, args)}`
                : `u_${base}${args ? `(${args})` : ""} :- not ${application(base, args)}, not f_${application(base, args)}`,
        )
    }

    // --- what the driver may show ----------------------------------------------------------
    const declared = new Set<string>(["override", "dom"])
    for (const name of norms.keys()) {
        declared.add(`applies_${name}`)
        declared.add(`f_applies_${name}`)
        declared.add(`holds_${name}`)
        if (defeatedNorms.has(name)) declared.add(`defeated_${name}`)
    }
    for (const name of violatedNorms) {
        declared.add(`violated_${name}`)
        declared.add(`not_violated_${name}`)
    }
    for (const name of relations.values()) {
        declared.add(name)
        declared.add(`f_${name}`)
        declared.add(`u_${name}`)
    }
    for (const name of [...declared].sort()) clause(`backend_predicate(${name})`)

    const source = [...head, "", ...body, ""].join("\n")
    return { source, norms, individuals, relations: relationIri }
}

// What the driver wrote for one answer: the query's polarity, its binding, the model's own
// atoms and the proof tree's goals, as JSON terms.
type JsonValue = string | number | null | JsonValue[] | { f: string; a: JsonValue[] }

interface AnswerJson {
    n: string
    p: string
    vars: JsonValue[]
    model: JsonValue[]
    proof: string[]
}

const atomText = (value: JsonValue | undefined): string => (typeof value === "string" ? value : "")

// A JSON term back to the IR: individuals through the compiler's table, numbers as numeric
// data, `lit(Type, Value)` as typed data, everything else a function term.
function decodeTerm(value: JsonValue, individuals: Map<string, Term>): Term {
    if (typeof value === "string") return individuals.get(value) ?? { kind: "ind", text: value }
    if (typeof value === "number") return { kind: "data", type: "number", value: String(value) }
    if (value === null) return { kind: "var", name: "_" }
    if (Array.isArray(value)) return { kind: "fun", name: "list", args: value.map((item) => decodeTerm(item, individuals)) }
    if (value.f === "lit" && value.a.length === 2) return { kind: "data", type: atomText(value.a[0]), value: atomText(value.a[1]) }
    if (value.f === "fun") return { kind: "fun", name: atomText(value.a[0]), args: value.a.slice(1).map((item) => decodeTerm(item, individuals)) }
    return { kind: "fun", name: value.f, args: value.a.map((item) => decodeTerm(item, individuals)) }
}

interface GroundEntry {
    binding: Map<string, Term>
    holds: boolean
    refuted: boolean
    applies: boolean
    unknown: boolean
    proof: string[]
}

// One answer per polarity and grounding, read into the verdicts the contract promises.
function readAnswers(base: RuleBase, scenario: Scenario, program: ScaspProgram, answers: AnswerJson[]): Evaluation {
    const entries = new Map<string, Map<string, GroundEntry>>() // norm id -> grounding key -> entry
    const missing: MissingFact[] = []

    for (const answer of answers) {
        const normId = program.norms.get(answer.n)
        if (!normId) continue
        const norm = base.norms.find((candidate) => candidate.id === normId)!
        const names = [...variablesOf(norm)].sort()
        const terms = answer.vars.map((value) => decodeTerm(value, program.individuals))
        // A variable the solver left free keeps its own name: it reads as the quantified
        // subject it is, never as an anonymous "_".
        const binding = new Map<string, Term>(
            names.map((name, index) => {
                const value = terms[index]
                return [name, value && !(value.kind === "var" && value.name === "_") ? value : { kind: "var", name }]
            }),
        )
        const key = terms.map(termKey).join("|")

        if (answer.p === "missing") {
            const atom = terms[0]
            if (atom && atom.kind === "fun") {
                const relation = program.relations.get(atom.name)
                if (relation) missing.push({ atom: { relation, args: atom.args }, changes: normId })
            }
            continue
        }

        const own = entries.get(normId) ?? new Map<string, GroundEntry>()
        entries.set(normId, own)
        const entry: GroundEntry = own.get(key) ?? { binding, holds: false, refuted: false, applies: false, unknown: false, proof: [] }
        own.set(key, entry)
        if (answer.p === "holds") Object.assign(entry, { holds: true, proof: answer.proof })
        else if (answer.p === "refuted") {
            entry.refuted = true
            // Keep the why-not proof too: it names the override that fired.
            if (!entry.proof.length) entry.proof = answer.proof
        }
        else if (answer.p === "applies") entry.applies = true
        else if (answer.p === "unknown") entry.unknown = true
    }

    const norms: NormVerdict[] = []
    for (const norm of base.norms) {
        if (norm.deontic.modality === "Constitutive") continue
        const own = [...(entries.get(norm.id)?.values() ?? [])]
        const instances = own.filter((entry) => entry.applies)
        const winning = instances.find((entry) => entry.holds && !entry.refuted)
        const allOut = instances.length > 0 && instances.every((entry) => entry.refuted && !entry.holds)
        const anyUnknown = own.some((entry) => entry.unknown)
        const outcome: Outcome = winning
            ? "proved"
            : instances.length === 0
              ? anyUnknown
                  ? "unknown"
                  : "refuted"
              : allOut
                ? "refuted"
                : "unknown"

        // Only a decided verdict has a proof to show: the winning instance of a proved norm,
        // the defeated instance of a refuted one - which never applies, so it is looked up
        // among all of the norm's groundings, not just the applicable ones. An unknown answer
        // has no proof of its own.
        const display = winning ?? (outcome === "refuted" ? own.find((entry) => entry.refuted) : undefined)
        const binding = winning?.binding
        const deontic = norm.deontic
        // The justification is read from the proof itself: the norms it names, the edges it
        // applies - not from the whole model, which holds every unrelated atom too.
        const rules = [norm.id]
        const overrides: string[] = []
        for (const line of display?.proof ?? []) {
            for (const match of line.matchAll(/(?<!-)holds_(n_[A-Za-z0-9_]+)/g)) {
                const id = program.norms.get(match[1]!)
                if (id && id !== norm.id && !rules.includes(id)) rules.push(id)
            }
            for (const match of line.matchAll(/override\((n_[A-Za-z0-9_]+),\s*(n_[A-Za-z0-9_]+)\)/g)) {
                const over = program.norms.get(match[1]!)
                const under = program.norms.get(match[2]!)
                if (over && under && !overrides.includes(`${over}->${under}`)) overrides.push(`${over}->${under}`)
            }
        }

        norms.push({
            norm: norm.id,
            modality: deontic.modality,
            bearer: deontic.bearer ? (binding ? substituteTerm(deontic.bearer, binding) : deontic.bearer) : undefined,
            content: binding ? substitute(deontic.content, binding) : deontic.content,
            outcome,
            justification: {
                rules,
                overrides,
                sources: norm.sources,
                proof: display?.proof ?? [],
            },
        })
    }

    return { backend: "scasp", asOf: scenario.asOf, norms, missing }
}

// Whether s(CASP) can run here at all: SWI-Prolog and the s(CASP) pack it loads. The tests
// skip, rather than fail, on a machine without it, and the chat falls back to the oracle.
// The probe runs once per process: a machine does not gain or lose SWI-Prolog while it serves.
let probed: boolean | undefined

export function available(): boolean {
    if (probed === undefined) {
        const probe = spawnSync("swipl", ["-q", "-g", "use_module(library(sscasp)),halt"], { encoding: "utf8" })
        probed = probe.status === 0
    }
    return probed
}

export function evaluate(base: RuleBase, scenario: Scenario, options: EvaluatorOptions = {}): Evaluation {
    const program = compile(base, scenario, options)
    const directory = mkdtempSync(join(tmpdir(), "scasp-"))
    const file = join(directory, "program.pl")
    writeFileSync(file, program.source)
    try {
        const run = spawnSync("swipl", ["-q", join(import.meta.dirname, "driver.pl"), "--", file], {
            encoding: "utf8",
            timeout: 120_000,
        })
        if (run.error) throw run.error
        if (run.status !== 0) throw new Error(`s(CASP) failed (${run.status}): ${run.stderr || run.stdout}`)
        const output = JSON.parse(run.stdout) as { answers: AnswerJson[] }
        return readAnswers(base, scenario, program, output.answers)
    } finally {
        rmSync(directory, { recursive: true, force: true })
    }
}

// The same evaluation without holding the process: a server answering other requests (the
// chat's streams among them) must not stand still for the up to two minutes a solve may take.
export async function evaluateAsync(base: RuleBase, scenario: Scenario, options: EvaluatorOptions = {}): Promise<Evaluation> {
    const program = compile(base, scenario, options)
    const directory = mkdtempSync(join(tmpdir(), "scasp-"))
    const file = join(directory, "program.pl")
    writeFileSync(file, program.source)
    try {
        const stdout = await new Promise<string>((resolve, reject) => {
            execFile(
                "swipl",
                ["-q", join(import.meta.dirname, "driver.pl"), "--", file],
                { encoding: "utf8", timeout: 120_000, maxBuffer: 64 * 1024 * 1024 },
                (error, out, err) => {
                    if (error) reject(new Error(`s(CASP) failed (${error.code ?? error.signal ?? "error"}): ${err || out || error.message}`))
                    else resolve(out)
                },
            )
        })
        const output = JSON.parse(stdout) as { answers: AnswerJson[] }
        return readAnswers(base, scenario, program, output.answers)
    } finally {
        rmSync(directory, { recursive: true, force: true })
    }
}
