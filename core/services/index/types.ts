// The vocabulary of an Entry's `type`: French words whatever the edition, as digits.solutions
// settled on them when it first read the indexes. `type` is "" when the index line gave none.
//
// Legal texts: dahir, dahir-loi, loi, loi organique, loi-cadre, décret, décret-loi, arrêté,
// arrêté conjoint, décision, décision conjointe, circulaire, ordre, lettre.
// Other items: erratum, communiqué, avis, règlement intérieur, convention, accord, protocole,
// traité, summary, list, register, minutes, report, and `other` (a heading that is none of these).

export const TYPES = [
    "dahir", "dahir-loi", "loi", "loi organique", "loi-cadre",
    "décret", "décret-loi",
    "arrêté", "arrêté conjoint",
    "décision", "décision conjointe",
    "circulaire", "ordre", "lettre",
    "erratum", "communiqué", "avis", "règlement intérieur",
    "convention", "accord", "protocole", "traité",
    "summary", "list", "register", "minutes", "report",
    "other",
] as const

export type EntryType = (typeof TYPES)[number]

// Spellings digits.solutions' vision reads produced for the types above (accents dropped, the
// hyphen or underscore of a compound read as a space), and the Arabic words a few reads kept.
const ALIASES: Record<string, EntryType> = {
    "decision": "décision",
    "decision conjointe": "décision conjointe",
    "decision conjoint": "décision conjointe",
    "decre": "décret",
    "decree": "décret",
    "decret": "décret",
    "decree loi": "décret-loi",
    "arrete": "arrêté",
    "arret": "arrêté",
    "arreter": "arrêté",
    "arrete conjoint": "arrêté conjoint",
    "arrete conjointe": "arrêté conjoint",
    "قرار": "arrêté",
    "قرار مشترك": "arrêté conjoint",
    "مرسوم": "décret",
    "مقرر": "décision",
}

// A spelling reduced to what is compared: lower case, no accents, hyphens and underscores as spaces.
function key(type: string): string {
    return type.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-_\s]+/g, " ").trim()
}

const CANONICAL = new Map<string, EntryType>(TYPES.map((type) => [key(type), type]))

// The vocabulary's spelling of `type`, or `type` trimmed when it is not a known spelling (the
// verification flags it as type-unknown). "" stays "".
export function normalizeType(type: string): string {
    const k = key(type)
    return CANONICAL.get(k) ?? ALIASES[k] ?? type.trim()
}

export function isKnownType(type: string): type is EntryType {
    return (TYPES as readonly string[]).includes(type)
}
