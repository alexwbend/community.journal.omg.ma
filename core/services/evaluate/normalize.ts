// The normalizer: one LegalRuleML companion in, one RuleBase out.
//
// This is the shared policy every backend inherits, so it is written once here rather than in
// each compiler: a `then` deontic operator is the norm's head (modality, bearer, content); a
// plain `then` atom takes its modality from the Association that targets the statement, or is
// constitutive; `And`/`Or`/`Neg` keep their shape (strong negation distinguished from failure);
// a deontic operator inside a condition stays a deontic formula (the backend decides whether it
// can carry it); Override statements become edges between statement keys; strength comes from
// the rule, its own strength elements, or the Context that scopes it, defeasible by default.
//
// Nothing is dropped silently: whatever the IR cannot carry is a finding, and a backend that
// cannot carry a finding refuses the base rather than answering around it.
//
// Pure: a string in, a RuleBase out.

import type { Atom, Deontic, Formula, Modality, Norm, Override, RuleBase, Strength, Term } from "./types"
import { attribute, child, descendants, elementChildren, localName, parse, textOf, type Element } from "./xml"

const MODALITIES = new Set<string>(["Obligation", "Permission", "Prohibition", "Right", "Compliance", "Reparation", "Constitutive"])

const isModality = (name: string): name is Modality => MODALITIES.has(name)

export function normalize(xml: string): RuleBase {
    const root = parse(xml)
    resolveAtomReferences(root)
    const findings: string[] = []

    // The anchors each LegalSource key stands for.
    const anchors = new Map<string, string>()
    for (const source of descendants(root, "LegalSource")) {
        const key = attribute(source, "key")
        const anchor = attribute(source, "sameAs")
        if (key && anchor) anchors.set(key, anchor)
    }

    // What each Association says about the statement it targets.
    const associations = new Map<string, { modality?: string; sources: string[] }>()
    for (const association of descendants(root, "Association")) {
        const target = descendants(association, "toTarget")[0]
        const key = target ? attribute(target, "keyref")?.replace(/^#/, "") : undefined
        if (!key) {
            findings.push("an Association without a toTarget")
            continue
        }
        const modality = descendants(association, "appliesModality").map((element) => attribute(element, "iri")).find(Boolean)
        const sources = descendants(association, "appliesSource")
            .map((element) => attribute(element, "keyref"))
            .filter((reference): reference is string => Boolean(reference))
            .map((reference) => anchors.get(reference.replace(/^#/, "")) ?? reference)
        const entry = associations.get(key) ?? { sources: [] }
        entry.modality ??= modality
        for (const source of sources) if (!entry.sources.includes(source)) entry.sources.push(source)
        associations.set(key, entry)
    }

    const norms: Norm[] = []
    for (const statement of [...descendants(root, "PrescriptiveStatement"), ...descendants(root, "ConstitutiveStatement")]) {
        const id = attribute(statement, "key") ?? `statement-${norms.length + 1}`
        const template = child(statement, "hasTemplate")
        const rule = template ? child(template, "Rule") : undefined
        if (!rule) {
            findings.push(`${id}: no rule template`)
            continue
        }
        const then = child(rule, "then")
        if (!then) {
            findings.push(`${id}: no then`)
            continue
        }
        const association = associations.get(id)
        const deontic = headOf(then, association?.modality, findings)
        if (!deontic) {
            findings.push(`${id}: no deontic head or content`)
            continue
        }
        // Our convention: a Prohibition's content is the positive act. A companion that wraps
        // it in a strong negation is read that way, and the rewrite is recorded, never silent
        // (the corpus' Prohibitions are inconsistent exactly here).
        if (deontic.modality === "Prohibition" && deontic.content.kind === "neg" && deontic.content.strong) {
            findings.push(`${id}: Prohibition wraps a strong negation; read as the positive act`)
            deontic.content = deontic.content.formula
        }
        norms.push({
            id,
            template: attribute(rule, "key") ?? id,
            deontic,
            condition: child(rule, "if") ? formulaOf(child(rule, "if")!, findings) : { kind: "true" },
            strength: strengthOf(root, statement, rule, id),
            sources: association?.sources ?? [],
        })
    }

    const overrides: Override[] = descendants(root, "Override")
        .map((element) => ({
            over: (attribute(element, "over") ?? "").replace(/^#/, ""),
            under: (attribute(element, "under") ?? "").replace(/^#/, ""),
        }))
        .filter((override) => override.over && override.under)

    // Alternatives are a modelling choice between statements, not a formula: the IR carries
    // none, and says so rather than quietly reading one of them.
    for (const alternatives of descendants(root, "Alternatives")) {
        const members = descendants(alternatives, "hasAlternative")
            .map((element) => attribute(element, "keyref")?.replace(/^#/, ""))
            .filter(Boolean)
        findings.push(`alternatives ${attribute(alternatives, "key") ?? "(unnamed)"} are not carried: ${members.join(", ")}`)
    }

    return { norms, overrides, findings }
}

// The deontic head of a `then` (or of a nested operator): unwrap the formula wrappers, then
// read the operator. A plain atom takes the Association's modality, or is constitutive.
function headOf(element: Element, fallback: string | undefined, findings: string[]): Deontic | null {
    let node = element
    while (["then", "formula", "strong"].includes(localName(node.name))) {
        const parts = elementChildren(node)
        if (!parts.length) return null
        node = parts[0]!
    }

    const name = localName(node.name)
    if (isModality(name)) {
        const slots = elementChildren(node).filter((part) => localName(part.name) === "slot")
        // The Bearer is a slot's marker; the term it bears is the slot's sibling.
        const bearerSlot = slots.find((slot) => child(slot, "Bearer"))
        const bearer = bearerSlot ? child(bearerSlot, "Bearer") : undefined
        const auxiliary = slots.filter((slot) => child(slot, "AuxiliaryParty"))
        const content = elementChildren(node).find((part) =>
            ["formula", "Atom", "Neg", "And", "Or", "Obligation", "Permission", "Prohibition", "Right", "Reparation", "Compliance"].includes(localName(part.name)),
        )
        return {
            modality: name,
            bearer: bearerSlot ? termOfSlot(bearerSlot, findings) : undefined,
            bearerIri: bearer ? attribute(bearer, "iri") : undefined,
            auxiliary: auxiliary.map((slot) => termOfSlot(slot, findings)).filter((term): term is Term => Boolean(term)),
            content: content ? formulaOf(content, findings) : { kind: "true" },
        }
    }

    const modality = fallback && isModality(localName(fallback)) ? localName(fallback) : "Constitutive"
    return { modality: modality as Modality, content: formulaOf(node, findings) }
}

function formulaOf(element: Element, findings: string[]): Formula {
    const name = localName(element.name)
    switch (name) {
        case "if":
        case "then":
        case "formula":
        case "strong":
        case "slot": {
            const parts = elementChildren(element)
            if (!parts.length) return { kind: "true" }
            if (parts.length === 1) return formulaOf(parts[0]!, findings)
            return { kind: "and", formulas: parts.map((part) => formulaOf(part, findings)) }
        }
        case "And":
            return { kind: "and", formulas: elementChildren(element).map((part) => formulaOf(part, findings)) }
        case "Or":
            return { kind: "or", formulas: elementChildren(element).map((part) => formulaOf(part, findings)) }
        case "Atom":
            return { kind: "atom", atom: atomOf(element, findings) }
        case "Neg": {
            const strong = child(element, "strong")
            return { kind: "neg", strong: Boolean(strong), formula: formulaOf(strong ?? element, findings) }
        }
        case "Violation":
            return { kind: "violation", norm: (attribute(element, "keyref") ?? "").replace(/^#/, "") }
        default: {
            if (isModality(name)) {
                const deontic = headOf(element, undefined, findings)
                if (deontic) return { kind: "deontic", deontic }
            }
            findings.push(`formula ${element.name} is not read`)
            return { kind: "true" }
        }
    }
}

function atomOf(element: Element, findings: string[]): Atom {
    const rel = descendants(element, "Rel")[0]
    const relation = rel ? attribute(rel, "iri") ?? textOf(rel) : ""
    if (!relation) findings.push("an Atom without a Rel")
    const args = elementChildren(element)
        .filter((part) => localName(part.name) === "arg")
        .sort((left, right) => Number(attribute(left, "index") ?? 0) - Number(attribute(right, "index") ?? 0))
        .map((arg) => {
            const part = elementChildren(arg)[0]
            return part ? termOf(part, findings) : { kind: "ind" as const }
        })
    return { relation, args }
}

function termOfSlot(element: Element, findings: string[]): Term | undefined {
    const term = elementChildren(element).find((part) => ["Ind", "Var", "Data"].includes(localName(part.name)))
    return term ? termOf(term, findings) : undefined
}

function termOf(element: Element, findings: string[]): Term {
    switch (localName(element.name)) {
        case "Var":
            return { kind: "var", name: textOf(element) }
        case "Ind": {
            const iri = attribute(element, "iri")
            return iri ? { kind: "ind", iri } : { kind: "ind", text: textOf(element) }
        }
        case "Data":
            return { kind: "data", type: (attribute(element, "type") ?? "").replace(/^.*:/, ""), value: textOf(element) }
        case "Expr": {
            const fun = descendants(element, "Fun")[0]
            const args = elementChildren(element)
                .filter((part) => localName(part.name) === "arg")
                .sort((left, right) => Number(attribute(left, "index") ?? 0) - Number(attribute(right, "index") ?? 0))
                .map((arg) => {
                    const part = elementChildren(arg)[0]
                    return part ? termOf(part, findings) : { kind: "ind" as const }
                })
            return { kind: "fun", name: fun ? attribute(fun, "iri") ?? textOf(fun) : "", args }
        }
        default:
            findings.push(`term ${element.name} is not read`)
            return { kind: "ind" }
    }
}

// A compactified Atom may only carry a keyref to the Atom that declares its Rel and arguments;
// the reference is expanded in place so the rest of the reader sees one shape.
function resolveAtomReferences(root: Element): void {
    const declared = new Map<string, Element>()
    for (const atom of descendants(root, "Atom")) {
        const key = attribute(atom, "key")
        if (key && descendants(atom, "Rel").length) declared.set(key, atom)
    }
    for (const atom of descendants(root, "Atom")) {
        const reference = attribute(atom, "keyref")
        if (!reference || descendants(atom, "Rel").length) continue
        const target = declared.get(reference)
        if (target) atom.children = [...target.children]
    }
}

// The rule's strength: its own attribute, the strength element it carries, or the Context that
// scopes the statement. LegalRuleML's default is defeasible.
function strengthOf(root: Element, statement: Element, rule: Element, id: string): Strength {
    const declared = attribute(rule, "strength")
    if (declared === "strict") return "strict"
    if (declared === "defeater") return "defeater"
    if (declared === "defeasible") return "defeasible"

    const carried = (element: Element): Strength | undefined => {
        if (descendants(element, "StrictStrength").length) return "strict"
        if (descendants(element, "Defeater").length) return "defeater"
        if (descendants(element, "DefeasibleStrength").length) return "defeasible"
        return undefined
    }
    const own = carried(rule) ?? carried(statement)
    if (own) return own

    for (const context of descendants(root, "Context")) {
        const scopes = descendants(context, "inScope").map((element) => attribute(element, "keyref")?.replace(/^#/, ""))
        if (!scopes.includes(id)) continue
        for (const strength of descendants(context, "appliesStrength")) {
            const iri = attribute(strength, "iri") ?? textOf(strength)
            if (/Strict/i.test(iri)) return "strict"
            if (/Defeater/i.test(iri)) return "defeater"
            if (/Defeasible/i.test(iri)) return "defeasible"
        }
        const fromElement = carried(context)
        if (fromElement) return fromElement
    }
    return "defeasible"
}
