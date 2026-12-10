// The vocabulary's shapes: what a term is, and what a registry of them carries.
//
// A term is the contract between the rule that writes an atom and the rule that later reads
// it. Two rules chain only when the atom is the same: same IRI, same arity, same kind of thing
// in each argument slot. The registry is where that is declared once, so the conversion picks
// from it instead of minting a private dialect per act (the census: 485 relations over 48
// companions, 374 used once).
//
// Terms and definitions are kept apart on purpose: a term is global and stable, a definition
// is act-scoped and dated (an act may define a word differently from another, and an amendment
// may rebind it). `definedBy` is that edge, not a field of the term's identity.

// What a term names. A relation is the only predicate an atom may write; a class, role,
// quantity or individual is an argument type (a thing that fills a slot).
export type TermKind = "class" | "relation" | "role" | "quantity" | "individual"

// The lifecycle every comparator converges on (EuroVoc, SNOMED, Wikidata, schema.org):
// a candidate is usable but unreviewed, shared is the governed tier, deprecated is kept with
// a replacement pointer and never deleted.
export type TermStatus = "candidate" | "shared" | "deprecated"

// The argument kinds a signature may name: a small base set, or another term's id (a class
// used as an argument type, e.g. `person` in holdsRole(person, role, organization, date, date)).
export const BASE_KINDS = [
    "any",
    "person",
    "organization",
    "role",
    "document",
    "amount",
    "date",
    "duration",
    "number",
    "boolean",
    "text",
    "concept",
] as const

export type BaseKind = (typeof BASE_KINDS)[number]

export interface Signature {
    // One entry per argument, in order. `any` when the type is not known yet (a candidate may
    // say less than a shared term, which must type its slots).
    args: string[]
    // The last kind repeats: sets and lists (annexes 3 to 10) are one argument, not a new
    // predicate per count.
    variadic?: boolean
}

// One act's reading of a term. The same word may be defined by several acts; they stay
// separate records and are never merged automatically.
export interface TermDefinition {
    act: string // the act's Work IRI, or its corpus key while the IRI is unknown
    eId?: string // the provision that defines it, as the act spells it
    scope?: "article" | "chapter" | "act" | "act-with-implementing"
    mode?: "own" | "by-reference" | "open-textured"
    from?: string // ISO date the definition applies from
    to?: string // ISO date it stops applying (a later act rebinding the word)
    note?: string
}

export interface Term {
    id: string // the local name, camelCase, language-neutral: holdsRole, annualRevenue
    kind: TermKind
    // Arabic and French are the corpus's own languages; English is the working label. A
    // candidate needs one label, a shared term all three.
    labels: { ar?: string; fr?: string; en?: string }
    definition: string // one sentence, in English, of what the term means
    // Relations declare their arguments; classes, roles, quantities and individuals are
    // argument types themselves and carry none.
    signature?: Signature
    status: TermStatus
    replacedBy?: string // deprecated only: the term that took its place
    aliases?: string[] // absolute IRIs that meant this term before a rename; read, never minted
    aligns?: { eurovoc?: string[]; lkif?: string } // subject indexing and upper-ontology alignment, not identity
    definedBy?: TermDefinition[]
}

// The registry is a versioned artifact (like the EuroVoc release the ontology publishes): the
// conversion reads a slice of it, the review gate writes the next version.
export interface Vocabulary {
    namespace: string
    version: string
    // Namespace prefixes that meant this vocabulary before a move: an IRI under one of them
    // resolves by its local name exactly as the canonical namespace does. Read, never minted.
    aliases?: string[]
    // True once the registry is the list the conversion must stay inside: an unresolved
    // relation then fails the gate. Until then it is a proposal for the review gate.
    closed?: boolean
    terms: Term[]
}
