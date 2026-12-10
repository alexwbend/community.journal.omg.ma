// The mechanical gate of the LegalRuleML conversion, the twin of the Akoma Ntoso one: the answer
// must be *valid* (against the OASIS LegalRuleML 1.0 XSD, checked with xmllint like the act's own
// gate), *grounded* (every rule's LegalSource anchors an eId that exists in its own act — the
// pair travels, so the anchors must resolve inside the paired act), *confined* (every deontic
// modality names one of LegalRuleML's own terms, from the deontic module schema/deontic.rdf: an
// obligation is an Obligation, never an invented modality), and, when a vocabulary is supplied,
// *spoken*: every relation is a term of the registry or a proposal the review gate will read, and
// no atom contradicts its term's signature (services/vocabulary). The counts the store keeps ride
// the same walk. Pure: no database, no model — the OASIS specimens under rules/examples are the
// harness, all four of them valid against the schema here.
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { checkUses, resolve, type Use, type Vocabulary } from "../vocabulary"

const SCHEMA = fileURLToPath(new URL("./schema/normal/lrml-normal.xsd", import.meta.url))

// LegalRuleML's own deontic terms: the closed list an appliesModality iri may name (whatever
// prefix declares the term, the term itself is the specification's).
const MODALITIES = new Set(["Obligation", "Permission", "Prohibition", "Right", "Compliance", "Reparation"])

export interface RulesCheck {
    valid: boolean
    schemaError: string | null
    grounded: boolean // every source anchors an eId of the act
    confined: boolean // every modality is one of LegalRuleML's own deontic terms
    obligations: number
    permissions: number
    prohibitions: number
    rules: number
    sources: number // how many LegalSource anchors the document declares
    ungrounded: string[] // the anchors that miss their act
    unconfined: string[] // the modalities outside the vocabulary
    vocabulary: VocabularyCheck | null // null when no registry was supplied
}

// The fourth check: how the companion speaks. An unresolved relation is a proposal for the
// review gate (a failure only once the registry is closed); a relation whose atom contradicts
// its term's signature is always a failure.
export interface VocabularyCheck {
    uses: number
    unresolved: string[] // IRIs the registry does not hold yet
    mismatched: string[] // "iri: finding" for an atom contradicting its term
    unnamed: string[] // "iri: finding" for a name carrying a value, unit or comparator
}

// Validity against the OASIS schema (xmllint reads the document on stdin); like the act gate, a
// passed validation says so on stderr.
export function validate(xml: string): { valid: boolean; error: string | null } {
    const result = spawnSync("xmllint", ["--nonet", "--noout", "--schema", SCHEMA, "-"], { input: xml, encoding: "utf8" })
    if (result.error) throw new Error(`xmllint could not run: ${result.error.message}`)
    const errors = (result.stderr ?? "").split("\n").filter((line) => line && !line.includes("validates"))
    return { valid: result.status === 0, error: errors.join(" | ").slice(0, 400) || null }
}

// The eIds an act anchors, as its own document spells them: attachment-prefixed ids
// (att_1__art_1) and bare ones (cit_1) both, so an anchor matches however deeply it was named.
function eIds(act: string): Set<string> {
    const full = [...act.matchAll(/\beId="([^"]+)"/g)].map((match) => match[1]!)
    const found = new Set(full)
    for (const id of full) {
        const separator = id.indexOf("__")
        if (separator > 0) found.add(id.slice(separator + 2))
    }
    return found
}

// The anchor as the act holds it: the sameAs's tail after its last separator, then the
// attachment prefix stripped the same way the act's own eIds are.
function bare(anchor: string): string {
    const tail = anchor.replace(/^.*[#/]/, "")
    const separator = tail.indexOf("__")
    return separator > 0 ? tail.slice(separator + 2) : tail
}

// The xsi:type a Data argument declares, mapped to the vocabulary's argument kinds.
const DATA_KINDS: Record<string, string> = {
    integer: "number",
    int: "number",
    long: "number",
    short: "number",
    decimal: "number",
    double: "number",
    float: "number",
    date: "date",
    dateTime: "date",
    boolean: "boolean",
    string: "text",
}

// An argument's kind as far as the document states it: a Data's declared type, a Var's unknown,
// an Ind's term when the registry names the IRI it carries.
function argumentKind(body: string, vocabulary: Vocabulary): string {
    const data = body.match(/<ruleml:Data\b[^>]*\bxsi:type="([^"]+)"/)
    if (data) return DATA_KINDS[data[1]!.replace(/^.*:/, "")] ?? "text"
    if (/<ruleml:Var\b/.test(body)) return "any"
    const individual = body.match(/<ruleml:Ind\b[^>]*\biri="([^"]+)"/)
    if (individual) return resolve(vocabulary, individual[1]!)?.id ?? "any"
    return "any"
}

// The relation uses the document walks: every Atom's Rel and the kind of each of its arguments,
// in index order.
function uses(xml: string, vocabulary: Vocabulary): Use[] {
    return [...xml.matchAll(/<ruleml:Atom\b[^>]*>([\s\S]*?)<\/ruleml:Atom>/g)].flatMap((match) => {
        const body = match[1]!
        const iri = body.match(/<ruleml:Rel\b[^>]*\biri="([^"]+)"/)?.[1]
        if (!iri) return []
        const args = [...body.matchAll(/<ruleml:arg\b[^>]*>([\s\S]*?)<\/ruleml:arg>/g)].map((arg) => argumentKind(arg[1]!, vocabulary))
        return [{ iri, args }]
    })
}

// The use check flattened to the strings a retry (or the review queue) reads.
function speak(uses: Use[], vocabulary: Vocabulary): VocabularyCheck {
    const check = checkUses(vocabulary, uses)
    const findings = (entries: { iri: string; findings: string[] }[]) =>
        entries.flatMap((entry) => entry.findings.map((finding) => `${entry.iri}: ${finding}`))
    return {
        uses: check.uses,
        unresolved: check.unresolved,
        mismatched: findings(check.mismatched),
        unnamed: findings(check.unnamed),
    }
}

export function checkRules(act: string, xml: string, vocabulary?: Vocabulary): RulesCheck {
    const verdict = validate(xml)
    // The document's sources, as its LegalSources declare them (sameAs carries the anchor).
    const anchors = [...xml.matchAll(/<lrml:LegalSource\b[^>]*\bsameAs="([^"]+)"/g)].map((match) => match[1]!)
    const ids = eIds(act)
    const ungrounded = [...new Set(anchors.filter((anchor) => !ids.has(bare(anchor))))]

    const modalities = [...xml.matchAll(/<lrml:appliesModality\b[^>]*\biri="([^"]+)"/g)].map((match) => match[1]!)
    const term = (iri: string) => iri.replace(/^.*[#/]/, "")
    const unconfined = [...new Set(modalities.filter((iri) => !MODALITIES.has(term(iri))))]

    return {
        valid: verdict.valid,
        schemaError: verdict.error,
        grounded: ungrounded.length === 0 && anchors.length > 0,
        confined: unconfined.length === 0 && modalities.length > 0,
        obligations: modalities.filter((iri) => term(iri) === "Obligation").length,
        permissions: modalities.filter((iri) => term(iri) === "Permission").length,
        prohibitions: modalities.filter((iri) => term(iri) === "Prohibition").length,
        rules: (xml.match(/<ruleml:Rule\b/g) ?? []).length,
        sources: anchors.length,
        ungrounded,
        unconfined,
        vocabulary: vocabulary ? speak(uses(xml, vocabulary), vocabulary) : null,
    }
}

export interface Verdict {
    ok: boolean
    findings: string // what a retry needs to know, pass or fail
    check: RulesCheck
}

// The gate as the enricher reads it: the schema must validate AND the rule reading must stand on
// its own act (grounding and confinement), and — when a vocabulary is supplied — no atom may
// contradict its term. Unresolved relations are reported as proposals, and fail only once the
// registry is closed.
export function judge(act: string, xml: string | null, vocabulary?: Vocabulary): Verdict {
    if (!xml) {
        const missing: RulesCheck = { valid: false, schemaError: "no LegalRuleML document in the answer", grounded: false, confined: false, obligations: 0, permissions: 0, prohibitions: 0, rules: 0, sources: 0, ungrounded: [], unconfined: [], vocabulary: null }
        return { ok: false, findings: "no LegalRuleML document in the answer", check: missing }
    }
    const check = checkRules(act, xml, vocabulary)
    const findings: string[] = []
    if (!check.valid) findings.push(`schema invalid (${check.schemaError})`)
    if (check.sources === 0) findings.push("no LegalSources: every rule needs its source — the act's provisions, anchored by their eIds")
    else if (check.ungrounded.length) findings.push(`sources that anchor nothing in the act: ${[...new Set(check.ungrounded.map(bare))].slice(0, 6).join(", ")} — anchor the act's own eIds`)
    if (check.unconfined.length) findings.push(`modalities outside LegalRuleML's vocabulary: ${[...new Set(check.unconfined.map((iri) => iri.replace(/^.*[#/]/, "")))].slice(0, 4).join(", ")} — only ${[...MODALITIES].join(", ")}`)
    if (check.vocabulary) {
        const spoken = check.vocabulary
        if (spoken.mismatched.length) findings.push(`atoms that contradict their term: ${spoken.mismatched.slice(0, 6).join("; ")}`)
        if (spoken.unresolved.length) {
            findings.push(
                vocabulary?.closed
                    ? `relations outside the closed vocabulary: ${spoken.unresolved.slice(0, 8).join(", ")}`
                    : `proposed relations (unresolved; the review gate will read them): ${spoken.unresolved.slice(0, 8).join(", ")}`,
            )
        }
        if (spoken.unnamed.length) findings.push(`names carrying a value, unit or comparator: ${spoken.unnamed.slice(0, 4).join("; ")}`)
    }
    const vocabularyOk = !check.vocabulary || (check.vocabulary.mismatched.length === 0 && (!vocabulary?.closed || check.vocabulary.unresolved.length === 0))
    return { ok: check.valid && check.grounded && check.confined && vocabularyOk, findings: findings.join("; ") || "passed the gate", check }
}
