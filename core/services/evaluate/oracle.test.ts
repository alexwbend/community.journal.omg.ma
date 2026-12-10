// The reference oracle on the shapes the IR promises: applicability, overrides and team defeat,
// the two ambiguity readings, strictness, constitutive derivation, variables and numeric
// built-ins, and the missing fact an unknown condition names.
//
//   bun test services/evaluate
import { expect, test } from "bun:test"
import { CAPABILITIES, evaluate } from "./oracle"
import type { Atom, Deontic, Evaluation, Formula, Modality, Norm, Override, RuleBase, Scenario, Strength, Term } from "./types"

const ind = (name: string): Term => ({ kind: "ind", iri: `http://example.org/${name}` })
const variable = (name: string): Term => ({ kind: "var", name })
const data = (value: string, type = "number"): Term => ({ kind: "data", type, value })
const atom = (relation: string, ...args: Term[]): Atom => ({ relation: `http://example.org/${relation}`, args })
const formula = (value: Atom): Formula => ({ kind: "atom", atom: value })
const deontic = (modality: Modality, content: Atom, bearer?: Term): Deontic => ({ modality, content: formula(content), bearer })
const norm = (id: string, head: Deontic, condition: Formula = { kind: "true" }, strength: Strength = "defeasible"): Norm => ({
    id,
    template: id,
    deontic: head,
    condition,
    strength,
    sources: [`#${id}`],
})
const base = (norms: Norm[], overrides: Override[] = []): RuleBase => ({ norms, overrides, findings: [] })
const scenario = (facts: Atom[], open: string[] = []): Scenario => ({ facts, open })
const verdict = (result: Evaluation, id: string) => result.norms.find((entry) => entry.norm === id)!

test("the oracle declares the capabilities the contract asks about", () => {
    expect(CAPABILITIES.teamDefeat).toBe(true)
    expect(CAPABILITIES.ambiguity).toBe("configurable")
})

test("an undefeated norm is proved, the norm it overrides is refuted", () => {
    const facts = [atom("delegate", ind("a"))]
    const permission = norm("permission", deontic("Permission", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))))
    const prohibition = norm("prohibition", deontic("Prohibition", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))))
    const result = evaluate(base([permission, prohibition], [{ over: "permission", under: "prohibition" }]), scenario(facts))
    expect(verdict(result, "permission").outcome).toBe("proved")
    expect(verdict(result, "prohibition").outcome).toBe("refuted")
    expect(verdict(result, "prohibition").justification.overrides).toEqual(["permission->prohibition"])
})

test("a strict norm cannot be overridden", () => {
    const facts = [atom("delegate", ind("a"))]
    const permission = norm("permission", deontic("Permission", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))))
    const prohibition = norm("prohibition", deontic("Prohibition", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))), "strict")
    const result = evaluate(base([permission, prohibition], [{ over: "permission", under: "prohibition" }]), scenario(facts))
    expect(verdict(result, "prohibition").outcome).toBe("proved")
    expect(verdict(result, "permission").outcome).toBe("proved")
})

test("a cycle is unknown when ambiguity propagates, and proves both when it blocks", () => {
    const facts = [atom("delegate", ind("a"))]
    const permission = norm("permission", deontic("Permission", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))))
    const prohibition = norm("prohibition", deontic("Prohibition", atom("sign", ind("a"))), formula(atom("delegate", ind("a"))))
    const overrides = [
        { over: "permission", under: "prohibition" },
        { over: "prohibition", under: "permission" },
    ]
    const propagating = evaluate(base([permission, prohibition], overrides), scenario(facts))
    expect([verdict(propagating, "permission").outcome, verdict(propagating, "prohibition").outcome]).toEqual(["unknown", "unknown"])
    const blocking = evaluate(base([permission, prohibition], overrides), scenario(facts), { ambiguity: "blocking" })
    expect([verdict(blocking, "permission").outcome, verdict(blocking, "prohibition").outcome]).toEqual(["proved", "proved"])
})

test("constitutive norms derive facts before prescriptive ones apply", () => {
    const decree = ind("decree")
    const constitutive = norm("constitutive", { modality: "Constitutive", content: formula(atom("hasPeriod", decree)) }, formula(atom("inForce", decree)))
    const prescriptive = norm("prescriptive", deontic("Obligation", atom("prepareStatements", decree)), formula(atom("hasPeriod", decree)))
    const result = evaluate(base([constitutive, prescriptive]), scenario([atom("inForce", decree)]))
    expect(verdict(result, "prescriptive").outcome).toBe("proved")
})

test("variables range over the active domain and numeric built-ins compute", () => {
    const union = ind("u")
    const condition: Formula = {
        kind: "and",
        formulas: [
            formula(atom("annualRevenue", variable("U"), variable("A"))),
            { kind: "atom", atom: atom("ge", variable("A"), data("500000")) },
        ],
    }
    const normAbove = norm("above", deontic("Obligation", atom("prepareStatements", variable("U")), variable("U")), condition)
    const rich = evaluate(base([normAbove]), scenario([atom("annualRevenue", union, data("600000"))]))
    expect(verdict(rich, "above").outcome).toBe("proved")
    expect(verdict(rich, "above").content).toEqual({ kind: "atom", atom: atom("prepareStatements", union) })

    const poor = evaluate(base([normAbove]), scenario([atom("annualRevenue", union, data("400000"))]))
    expect(verdict(poor, "above").outcome).toBe("refuted")
})

test("an open predicate leaves the condition unknown and names the missing fact", () => {
    const office = atom("office", ind("a"))
    const normOpen = norm("open", deontic("Permission", atom("sign", ind("a"))), formula(office))
    const result = evaluate(base([normOpen]), scenario([], [office.relation]))
    expect(verdict(result, "open").outcome).toBe("unknown")
    expect(result.missing).toContainEqual({ atom: office, changes: "open" })
})

test("a closed predicate that no fact states is false, and negation reads it", () => {
    const office = atom("office", ind("a"))
    const condition: Formula = { kind: "neg", strong: false, formula: formula(office) }
    const normNegated = norm("negated", deontic("Permission", atom("sign", ind("a"))), condition)
    expect(verdict(evaluate(base([normNegated]), scenario([])), "negated").outcome).toBe("proved")
})
