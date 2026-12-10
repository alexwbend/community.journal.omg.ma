// The s(CASP) backend against the reference oracle: the compiler's own shapes, and the
// differential contract - on the same rule base and scenario, both must give every norm the
// same three-valued outcome, with the same applied overrides and the same missing facts.
//
//   bun test services/evaluate
//
// Without SWI-Prolog (and the s(CASP) pack) the differential tests skip; the compiler tests
// still run, because compiling is pure.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { normalize } from "./normalize"
import { evaluate as oracle } from "./oracle"
import { available, CAPABILITIES, compile, evaluate } from "./scasp"
import type { Atom, Deontic, Evaluation, Formula, Modality, Norm, RuleBase, Scenario, Strength, Term } from "./types"

const sCASP = available()
const runnable = sCASP ? test : test.skip

const companion = (name: string): RuleBase => normalize(readFileSync(path.join(import.meta.dirname, "examples", `${name}.lrml`), "utf8"))
const specimen = (name: string): RuleBase => normalize(readFileSync(path.join(import.meta.dirname, "..", "rules", "examples", `${name}-normal.lrml`), "utf8"))

const ind = (iri: string): Term => ({ kind: "ind", iri })
const text = (value: string): Term => ({ kind: "ind", text: value })
const atom = (relation: string, ...args: Term[]): Atom => ({ relation, args })
const formula = (value: Atom): Formula => ({ kind: "atom", atom: value })
const deontic = (modality: Modality, content: Atom): Deontic => ({ modality, content: formula(content) })
const norm = (id: string, head: Deontic, condition: Formula = { kind: "true" }, strength: Strength = "defeasible"): Norm => ({
    id,
    template: id,
    deontic: head,
    condition,
    strength,
    sources: [`#${id}`],
})
const base = (norms: Norm[], overrides: { over: string; under: string }[] = []): RuleBase => ({ norms, overrides, findings: [] })

const outcomes = (evaluation: Evaluation): Record<string, string> =>
    Object.fromEntries(evaluation.norms.map((verdict) => [verdict.norm, verdict.outcome]))
const missingKeys = (evaluation: Evaluation): string[] =>
    [...new Set(evaluation.missing.map((fact) => `${fact.atom.relation}(${fact.atom.args.map((arg) => JSON.stringify(arg)).join(",")}) -> ${fact.changes}`))].sort()

// The differential contract: same base and scenario in, same outcomes out.
function agree(base: RuleBase, scenario: Scenario, options = {}): { reference: Evaluation; backend: Evaluation } {
    const reference = oracle(base, scenario, options)
    const backend = evaluate(base, scenario, options)
    expect(outcomes(backend)).toEqual(outcomes(reference))
    return { reference, backend }
}

// --- the compiler's own shapes -------------------------------------------------------------

test("a norm compiles to applicability, both polarities and a defeat test", () => {
    const permission = norm("perm", deontic("Permission", atom("http://example.org/sign", { kind: "var", name: "X" })), formula(atom("http://example.org/delegate", { kind: "var", name: "X" })))
    const prohibition = norm("prohib", deontic("Prohibition", atom("http://example.org/sign", { kind: "var", name: "X" })), formula(atom("http://example.org/delegate", { kind: "var", name: "X" })))
    const program = compile(base([permission, prohibition], [{ over: "perm", under: "prohib" }]), { facts: [] })
    expect(program.source).toContain("applies_n_perm(V_X) :- r_delegate_1(V_X)")
    expect(program.source).toContain("f_applies_n_perm(V_X) :- f_r_delegate_1(V_X)")
    expect(program.source).toContain("holds_n_perm(V_X) :- applies_n_perm(V_X), not defeated_n_perm(V_X)")
    expect(program.source).toContain("-holds_n_perm(V_X) :- defeated_n_perm(V_X)")
    expect(program.source).toContain("defeated_n_prohib(V_X) :- applies_n_prohib(V_X), holds_n_perm(_)")
    // A strict norm is never defeated.
    const strict = compile(base([norm("fixed", deontic("Obligation", atom("http://example.org/pay")), { kind: "true" }, "strict"), prohibition], [{ over: "prohib", under: "fixed" }]), { facts: [] })
    expect(strict.source).not.toContain("defeated_n_fixed")
})

test("a closed relation gets a false predicate, an open one does not", () => {
    const condition = formula(atom("http://example.org/office", ind("http://example.org/a")))
    const ruleBase = base([norm("n", deontic("Permission", atom("http://example.org/sign", ind("http://example.org/a"))), condition)])
    expect(compile(ruleBase, { facts: [] }).source).toContain("f_r_office_1(A1) :- not r_office_1(A1)")
    expect(compile(ruleBase, { facts: [], open: ["http://example.org/office"] }).source).not.toContain("f_r_office_1(A1) :- not r_office_1(A1)")
})

test("a disjunctive condition becomes alternative clauses, never a `;`", () => {
    const condition: Formula = {
        kind: "or",
        formulas: [formula(atom("http://example.org/a")), { kind: "and", formulas: [formula(atom("http://example.org/b")), formula(atom("http://example.org/c"))] }],
    }
    const program = compile(base([norm("n", deontic("Obligation", atom("http://example.org/pay")), condition)]), { facts: [] })
    expect(program.source).toContain("applies_n_n :- r_a_0")
    expect(program.source).toContain("applies_n_n :- r_b_0, r_c_0")
    expect(program.source).not.toContain(";")
})

test("a normalizer finding is carried into the program, never dropped", () => {
    const ruleBase = specimen("ex11-maternity_alternatives")
    const program = compile(ruleBase, { facts: [] })
    for (const finding of ruleBase.findings) expect(program.source).toContain(`% Normalizer finding: ${finding}`)
})

test("the backend declares what it can and cannot do", () => {
    expect(CAPABILITIES.teamDefeat).toBe(true)
    expect(CAPABILITIES.ambiguity).toBe("configurable")
})

// --- the differential contract ---------------------------------------------------------------

runnable("the empty scenario: every norm of both companions agrees", () => {
    for (const name of ["ar-7391-2", "ar-7567-10"]) agree(companion(name), { facts: [] })
})

runnable("a delegation scenario: the permission is proved and the prohibitions are refuted", () => {
    const ridwan = ind("http://journal.omg.ma/ontology/person/ridwan-arsh")
    const minister = ind("http://journal.omg.ma/ontology/organization/ma/ministre-agriculture-peche-maritime-souverainete-alimentaire")
    const scenario: Scenario = {
        facts: [
            atom("http://journal.omg.ma/ontology/isDelegateOf", ridwan, minister),
            atom("http://journal.omg.ma/ontology/pertainsToSector", minister, ind("http://eurovoc.europa.eu/100267")),
        ],
    }
    const { backend } = agree(companion("ar-7567-10"), scenario)
    const verdict = (id: string) => backend.norms.find((entry) => entry.norm === id)!
    expect(verdict("ps-perm-1").outcome).toBe("proved")
    expect(verdict("ps-prohib-1").outcome).toBe("refuted")
    expect(verdict("ps-oblig-1").outcome).toBe("proved")
    expect(verdict("ps-perm-1").justification.proof?.length).toBeGreaterThan(0)
    expect(verdict("ps-perm-1").justification.sources.every((source) => source.startsWith("#"))).toBe(true)
})

runnable("an instrument makes the prohibition apply, and it defeats the permission with a visible override", () => {
    const ridwan = ind("http://journal.omg.ma/ontology/person/ridwan-arsh")
    const minister = ind("http://journal.omg.ma/ontology/organization/ma/ministre-agriculture-peche-maritime-souverainete-alimentaire")
    const scenario: Scenario = {
        facts: [
            atom("http://journal.omg.ma/ontology/isDelegateOf", ridwan, minister),
            atom("http://journal.omg.ma/ontology/pertainsToSector", minister, ind("http://eurovoc.europa.eu/100267")),
            atom("http://journal.omg.ma/ontology/isRegulatoryInstrument", ind("http://example.org/instrument")),
        ],
    }
    const { backend } = agree(companion("ar-7567-10"), scenario)
    const verdict = (id: string) => backend.norms.find((entry) => entry.norm === id)!
    expect(verdict("ps-prohib-1").outcome).toBe("proved")
    expect(verdict("ps-perm-1").outcome).toBe("refuted")
    // The defeat body names the edge, so the refuted permission says which override fired.
    expect(verdict("ps-perm-1").justification.overrides).toContain("ps-prohib-1->ps-perm-1")
})

runnable("an open predicate: an unknown condition and the missing fact that would flip it", () => {
    const ruleBase = companion("ar-7391-2")
    const scenario: Scenario = { facts: [], open: ["http://eurovoc.europa.eu/5314#annualRevenuesExceed"] }
    const { reference, backend } = agree(ruleBase, scenario)
    expect(backend.norms.find((entry) => entry.norm === "ps-8")!.outcome).toBe("unknown")
    // The oracle caps at three missing facts per grounding; the backend lists them all, so
    // every fact the oracle names must be among the backend's.
    for (const key of missingKeys(reference)) expect(missingKeys(backend)).toContain(key)
    expect(backend.missing.every((fact) => fact.changes.startsWith("ps-"))).toBe(true)
})

runnable("a cycle in a hand-built base: proved/refuted/unknown and blocking", () => {
    const permission = norm("permission", deontic("Permission", atom("http://example.org/sign", ind("http://example.org/a"))))
    const prohibition = norm("prohibition", deontic("Prohibition", atom("http://example.org/sign", ind("http://example.org/a"))))
    const overrides = [
        { over: "permission", under: "prohibition" },
        { over: "prohibition", under: "permission" },
    ]
    agree(base([permission, prohibition], overrides), { facts: [] })
    agree(base([permission, prohibition], overrides), { facts: [] }, { ambiguity: "blocking" })
})

runnable("a strict norm cannot be overridden, and the oracle agrees", () => {
    const prohibition = norm("prohibition", deontic("Prohibition", atom("http://example.org/sign", ind("http://example.org/a"))), { kind: "true" }, "strict")
    const permission = norm("permission", deontic("Permission", atom("http://example.org/sign", ind("http://example.org/a"))))
    const { backend } = agree(base([permission, prohibition], [{ over: "permission", under: "prohibition" }]), { facts: [] })
    expect(backend.norms.find((entry) => entry.norm === "prohibition")!.outcome).toBe("proved")
})

runnable("constitutive derivation feeds the prescriptive conditions", () => {
    const decree = ind("http://example.org/decree")
    const ruleBase: RuleBase = {
        norms: [
            norm("constitutive", { modality: "Constitutive", content: formula(atom("http://example.org/hasPeriod", decree)) }, formula(atom("http://example.org/inForce", decree))),
            norm("prescriptive", deontic("Obligation", atom("http://example.org/prepareStatements", decree)), formula(atom("http://example.org/hasPeriod", decree))),
        ],
        overrides: [],
        findings: [],
    }
    const { backend } = agree(ruleBase, { facts: [atom("http://example.org/inForce", decree)] })
    expect(backend.norms.find((entry) => entry.norm === "prescriptive")!.outcome).toBe("proved")
})

runnable("the OASIS defeasible specimen: strengths and overrides agree", () => {
    agree(specimen("ex8-defeasible"), { facts: [] })
})
