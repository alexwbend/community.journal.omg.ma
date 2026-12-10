// The evaluator's contract: one rule base every backend reads, one answer every backend gives.
//
// The normalizer turns a LegalRuleML companion into this IR (normalize.ts); a backend compiles
// the IR into its own program and runs it. The IR keeps exactly what the answer must explain:
// the norm's statement, its deontic head (modality, bearer, content), its condition, its
// strength, the sources it stands on, and the overrides between statements. Nothing here is
// backend-specific, and nothing here is legal text: the Arabic wording stays in the act.

export type Modality = "Obligation" | "Permission" | "Prohibition" | "Right" | "Compliance" | "Reparation" | "Constitutive"

// LegalRuleML's strengths: strict cannot be overridden, defeasible can, a defeater only blocks
// the rule it attacks without proving anything itself.
export type Strength = "strict" | "defeasible" | "defeater"

export interface Atom {
    relation: string // the Rel's IRI, as the document writes it
    args: Term[]
}

export type Term =
    | { kind: "var"; name: string }
    | { kind: "ind"; iri?: string; text?: string } // an individual: an IRI, or the text the document gives
    | { kind: "data"; type: string; value: string } // xsi:type's local name and the lexical value
    | { kind: "fun"; name: string; args: Term[] } // a function expression: Expr with Fun and args

export type Formula =
    | { kind: "true" }
    | { kind: "atom"; atom: Atom }
    | { kind: "and"; formulas: Formula[] }
    | { kind: "or"; formulas: Formula[] }
    | { kind: "neg"; formula: Formula; strong: boolean } // strong: ruleml:Neg/strong; else negation as failure
    | { kind: "deontic"; deontic: Deontic } // a deontic operator nested in a condition
    | { kind: "violation"; norm: string } // lrml:Violation keyref

export interface Deontic {
    modality: Modality
    bearer?: Term
    bearerIri?: string
    auxiliary?: Term[]
    content: Formula
}

export interface Norm {
    id: string // the statement's key
    template: string // the Rule's key, as a document may name it
    deontic: Deontic
    condition: Formula
    strength: Strength
    sources: string[] // the sameAs anchors of the LegalSources its Associations apply
}

export interface Override {
    over: string // statement key, # stripped
    under: string
}

export interface RuleBase {
    norms: Norm[]
    overrides: Override[]
    findings: string[] // constructs the normalizer met but the IR cannot carry
}

// What a case supplies: the facts, the date whose law applies, and the atoms to answer.
export interface Scenario {
    facts: Atom[] // ground atoms (the ABox)
    asOf?: string // ISO date: the consolidated expression in force then
    goals?: Atom[] // what to answer; empty means every norm's content
    // Relations whose absence is unknown rather than false: an open predicate (a question the
    // case has not answered). Every other relation is closed-world for the oracle.
    open?: string[]
}

export type Outcome = "proved" | "refuted" | "unknown"

export interface Justification {
    rules: string[] // the norm or fact ids the verdict stands on
    overrides: string[] // the override edges applied
    sources: string[] // the eIds the rules anchor
    proof?: string[] // the backend's proof tree, flattened: one indented goal per line
}

// The fact whose addition or removal would flip a verdict: the abduction the answer offers.
export interface MissingFact {
    atom: Atom
    changes: string // the norm or goal it would change
}

export interface NormVerdict {
    norm: string
    modality: Modality
    bearer?: Term
    content: Formula
    outcome: Outcome
    justification: Justification
}

export interface Evaluation {
    backend: string
    asOf?: string
    norms: NormVerdict[]
    missing: MissingFact[]
}

export interface EvaluatorOptions {
    // How an unresolved conflict reads: propagating keeps it `unknown` (cautious);
    // blocking lets neither side win. The operator chooses per deployment.
    ambiguity?: "propagating" | "blocking"
}

// What a backend can do, declared rather than discovered: the caller knows whether a proof
// tree, a why-not, an abduction or a numeric constraint will come back before it runs.
export interface Capabilities {
    proofTrees: boolean
    whyNot: boolean
    abduction: boolean
    numericConstraints: boolean
    strongNegation: boolean
    negationAsFailure: boolean
    teamDefeat: boolean
    ambiguity: "fixed" | "configurable"
}

// A backend is its pure compiler: the IR in, the backend's own program out. Running it is the
// backend module's own lifecycle (a process, a solver call), never part of this contract.
export interface Backend<Program = string> {
    id: string
    capabilities: Capabilities
    compile(base: RuleBase, scenario: Scenario, options?: EvaluatorOptions): Program
}
