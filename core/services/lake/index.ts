// The lake's identity: a stored Akoma Ntoso act read back into the FRBR spine
// (AknWork → AknExpression → AknManifestation) from what the document itself declares.
//
// The act is the authority on its own identity: its <FRBRWork><FRBRuri> and
// <FRBRExpression><FRBRuri> are the IRIs the vocabulary mints (services/akn/vocabulary), and
// they must agree with it and with each other. Nothing is guessed from the source row: a text's
// (language, number, position) is a key of the Bulletin officiel's tables, not a legal identity.
//
// Pure: nothing here reads the database, storage or network.
import { createHash } from "node:crypto"
import { LANGUAGES, type Language, manifestationIri, parseWorkIri } from "../akn/vocabulary"

// The R2 object key of a manifestation: its IRI without the leading slash. The IRI is the
// document's name; the key is where the lake stores it (AKN-NC 4.7, one format per key).
export function keyOf(expression: string, format = "akn"): string {
    return manifestationIri(expression, format).slice(1)
}

// The artifact's bytes, as the idempotence compare sees them.
export function hashOf(xml: string): string {
    return createHash("sha256").update(xml).digest("hex")
}

export interface ActIdentity {
    work: string // /akn/ma/act/dahir/2014-08-22/1-14-146
    expression: string // …/ara@2014-09-15
    language: Language // ar | fr | en, the expression's language
    version: string | null // YYYY-MM-DD (or YYYY), null for a first version (the dangling @)
    manifestation: string // …/ara@2014-09-15.akn
    key: string // akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15.akn
}

const VERSION = /^\d{4}(-\d{2}-\d{2})?$/

// The inner XML of an FRBR element, with any namespace prefix tolerated.
function blockOf(xml: string, entity: string): string | null {
    const match = new RegExp(`<(?:[\\w.-]+:)?${entity}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${entity}>`).exec(xml)
    return match?.[1] ?? null
}

// The value of the entity's <FRBRuri> (the entity IRI; <FRBRthis> is its component form).
function uriIn(xml: string, entity: string): string | null {
    const block = blockOf(xml, entity)
    if (!block) return null
    const match = /<(?:[\w.-]+:)?FRBRuri\b[^>]*?\bvalue\s*=\s*(["'])(.*?)\1/s.exec(block)
    return match?.[2] ?? null
}

function languageOf(xml: string): string | null {
    const block = blockOf(xml, "FRBRExpression")
    const match = block ? /<(?:[\w.-]+:)?FRBRlanguage\b[^>]*?\blanguage\s*=\s*(["'])(.*?)\1/.exec(block) : null
    return match?.[2] ?? null
}

// Reads an act's identity, throwing when the document does not declare one the vocabulary
// accepts. The checks are the invariants of the spine, not formatting preferences:
//   - the work is a Work IRI of the corpus' vocabulary (country, type, name, date, number);
//   - the expression is under that work, of a declared language, at a well-formed version;
//   - when the document declares <FRBRlanguage>, it is the expression's language;
//   - when it declares <FRBRManifestation>, it is the expression's Akoma Ntoso manifestation.
// The act's expression, or null when its document does not declare an identity the vocabulary
// accepts: a caller that only fills a legacy column leaves it null; the lake sweep reports why.
export function expressionOrNull(xml: string): string | null {
    try {
        return identityOf(xml).expression
    } catch {
        return null
    }
}

export function identityOf(xml: string): ActIdentity {
    const work = uriIn(xml, "FRBRWork")
    if (!work) throw new Error("lake: the act declares no <FRBRWork><FRBRuri>")
    if (!parseWorkIri(work)) throw new Error(`lake: ${work} is not a Work IRI of the corpus' vocabulary`)

    const expression = uriIn(xml, "FRBRExpression")
    if (!expression) throw new Error("lake: the act declares no <FRBRExpression><FRBRuri>")
    if (!expression.startsWith(`${work}/`)) throw new Error(`lake: expression ${expression} is not under work ${work}`)

    const suffix = expression.slice(work.length + 1)
    const at = suffix.lastIndexOf("@")
    if (at < 1) throw new Error(`lake: expression ${expression} carries no <language>@<version>`)
    const code = suffix.slice(0, at)
    const version = suffix.slice(at + 1) || null
    const language = (Object.keys(LANGUAGES) as Language[]).find((key) => LANGUAGES[key] === code)
    if (!language) throw new Error(`lake: expression ${expression} uses an undeclared language "${code}"`)
    if (version && !VERSION.test(version)) throw new Error(`lake: expression ${expression} has a malformed version "${version}"`)

    const declaredLanguage = languageOf(xml)
    if (declaredLanguage && declaredLanguage !== code) {
        throw new Error(`lake: expression ${expression} is ${code}, but <FRBRlanguage> says ${declaredLanguage}`)
    }

    const manifestation = manifestationIri(expression)
    const declaredManifestation = uriIn(xml, "FRBRManifestation")
    if (declaredManifestation && declaredManifestation !== manifestation) {
        throw new Error(`lake: manifestation ${declaredManifestation} disagrees with ${manifestation}`)
    }

    return { work, expression, language, version, manifestation, key: keyOf(expression) }
}
