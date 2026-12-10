// The corpus' document-type vocabulary, the way Akoma Ntoso itself types a document — nothing
// here is a classification of our own beside the standard's:
//
//   type    the document element immediately below <akomaNtoso>, one of the twelve the schema
//           defines (akomantoso30.xsd; Core vocabulary 4.2.1). Closed: the corpus never adds one.
//           A kind of document none of the specific types fits is a `doc` — "texts that are
//           legally valid but do not have any particular structure" — never a new element.
//   name    the local type: the document element's `name` attribute (required on every document
//           type, akomantoso30.xsd's attributeGroup `name`) and the value of <FRBRsubtype>. The
//           Naming Convention ties the two to the IRI's subtype slot (AKN-NC 4.5: the subtype
//           "MUST correspond to the content of the element <FRBRsubtype> … or, in its absence, to
//           the 'name' attribute"). Open, but declared: NAMES below is the one list, each name
//           declared under the single type it belongs to, with its Arabic, French and English
//           labels and the spellings the sources use for it. A new kind of document enters the
//           corpus by a new entry here — under its specific type if one fits, else under `doc`.
//   actor   the IRI's optional actor slot (AKN-NC 4.5, "consiglio" in /akn/it-45/act/legge/
//           consiglio/2004-05-24/11): the body whose own numbering the number belongs to, when the
//           number alone is not unique within (country, type, name) — a court's decisions, a
//           regulator's circulars. Declared like the names (ACTORS).
//
// The Work IRI is then /akn/<country>/<type>/<name>/[<actor>/]<date>/<number> (AKN-NC 4.5): the
// country ISO 3166-1 (`ma`), or an ISO 3166-2 subdivision for local acts (`ma-cas`); the date
// YYYY-MM-DD or YYYY; the number the document's own, its meaningful separators kept as dashes
// (2.21.928 → 2-21-928, 297/26 → 297-26), or `nn` when it has none. The Expression adds
// /<ISO 639-2 language>@<version date> (4.6.1), the Manifestation the format (4.7), and a
// component /!main (4.8.1). The acts converted so far (services/akn/prompt.md) already follow
// it: /akn/ma/act/dahir/2021-06-17/1-21-71/ara@2021-07-01.
//
// Pure: nothing here reads the database, storage or network.

// The document types of Akoma Ntoso 3.0, in the schema's order.
export const TYPES = [
    "amendmentList",
    "officialGazette",
    "documentCollection",
    "act",
    "bill",
    "debateReport",
    "debate",
    "statement",
    "amendment",
    "judgment",
    "portion",
    "doc",
] as const

export type DocumentType = (typeof TYPES)[number]

export function isType(value: unknown): value is DocumentType {
    return typeof value === "string" && (TYPES as readonly string[]).includes(value)
}

export interface Labels {
    ar: string
    fr: string
    en: string
}

interface Declared extends Labels {
    type: DocumentType
    // The other spellings the sources give the name (index lines, title prefixes, adala's
    // lawType, the parliament sites' kinds), compared after `fold`. The labels count too.
    aliases?: readonly string[]
}

// The local names, each under the one document type it belongs to. Slugs are lower-case French,
// dash-separated: the convention the converted acts already carry (dahir, loi, decret, arrete,
// arrete-conjoint, decision).
export const NAMES = {
    // ── act: normative texts as enacted ──
    "dahir": { type: "act", ar: "ظهير شريف", fr: "Dahir", en: "Dahir", aliases: ["ظهير"] },
    "dahir-loi": { type: "act", ar: "ظهير شريف بمثابة قانون", fr: "Dahir portant loi", en: "Dahir having force of law", aliases: ["dahir-loi", "ظهير بمثابة قانون"] },
    "loi": { type: "act", ar: "قانون", fr: "Loi", en: "Law" },
    "loi-organique": { type: "act", ar: "قانون تنظيمي", fr: "Loi organique", en: "Organic law" },
    "loi-cadre": { type: "act", ar: "قانون إطار", fr: "Loi-cadre", en: "Framework law", aliases: ["قانون-إطار"] },
    "decret": { type: "act", ar: "مرسوم", fr: "Décret", en: "Decree", aliases: ["decree", "decre"] },
    "decret-loi": { type: "act", ar: "مرسوم بقانون", fr: "Décret-loi", en: "Decree-law", aliases: ["decree loi"] },
    "arrete": { type: "act", ar: "قرار", fr: "Arrêté", en: "Order", aliases: ["arret", "arreter"] },
    "arrete-conjoint": { type: "act", ar: "قرار مشترك", fr: "Arrêté conjoint", en: "Joint order", aliases: ["arrete conjointe"] },
    "decision": { type: "act", ar: "مقرر", fr: "Décision", en: "Decision" },
    "decision-conjointe": { type: "act", ar: "مقرر مشترك", fr: "Décision conjointe", en: "Joint decision", aliases: ["decision conjoint"] },
    "circulaire": { type: "act", ar: "منشور", fr: "Circulaire", en: "Circular", aliases: ["دورية"] },
    "instruction": { type: "act", ar: "تعليمة", fr: "Instruction", en: "Instruction", aliases: ["تعليمات"] },
    "ordre": { type: "act", ar: "أمر", fr: "Ordre", en: "Order (ordre)" },
    "reglement-interieur": { type: "act", ar: "نظام داخلي", fr: "Règlement intérieur", en: "Rules of procedure" },
    "convention": { type: "act", ar: "اتفاقية", fr: "Convention", en: "Convention" },
    "accord": { type: "act", ar: "اتفاق", fr: "Accord", en: "Agreement" },
    "protocole": { type: "act", ar: "بروتوكول", fr: "Protocole", en: "Protocol" },
    "traite": { type: "act", ar: "معاهدة", fr: "Traité", en: "Treaty" },

    // ── bill: texts on their way to becoming acts ──
    "projet-de-loi": { type: "bill", ar: "مشروع قانون", fr: "Projet de loi", en: "Government bill" },
    "projet-de-loi-organique": { type: "bill", ar: "مشروع قانون تنظيمي", fr: "Projet de loi organique", en: "Government organic bill" },
    "projet-de-loi-cadre": { type: "bill", ar: "مشروع قانون إطار", fr: "Projet de loi-cadre", en: "Government framework bill" },
    "projet-de-decret-loi": { type: "bill", ar: "مشروع مرسوم بقانون", fr: "Projet de décret-loi", en: "Draft decree-law" },
    "projet-de-decret": { type: "bill", ar: "مشروع مرسوم", fr: "Projet de décret", en: "Draft decree" },
    "proposition-de-loi": { type: "bill", ar: "مقترح قانون", fr: "Proposition de loi", en: "Private member's bill" },
    "proposition-de-loi-organique": { type: "bill", ar: "مقترح قانون تنظيمي", fr: "Proposition de loi organique", en: "Private member's organic bill" },
    "proposition-de-loi-cadre": { type: "bill", ar: "مقترح قانون إطار", fr: "Proposition de loi-cadre", en: "Private member's framework bill" },

    // ── debate and debateReport: the parliamentary record ──
    "seance": { type: "debate", ar: "محضر الجلسة", fr: "Compte rendu de séance", en: "Record of sitting" },
    "rapport-commission": { type: "debateReport", ar: "تقرير اللجنة", fr: "Rapport de commission", en: "Committee report" },

    // ── judgment ──
    "controle-de-constitutionnalite": { type: "judgment", ar: "المراقبة الدستورية", fr: "Contrôle de constitutionnalité", en: "Constitutional review" },
    "contentieux-electoral": { type: "judgment", ar: "المنازعات الانتخابية", fr: "Contentieux électoral", en: "Electoral dispute" },
    "competence-diverse": { type: "judgment", ar: "اختصاصات أخرى", fr: "Autres compétences", en: "Other jurisdiction" },

    // ── statement: formal declarations ──
    "communique": { type: "statement", ar: "بلاغ", fr: "Communiqué", en: "Communiqué" },
    "lettre": { type: "statement", ar: "رسالة", fr: "Lettre", en: "Letter" },

    // ── officialGazette: one name per numbered series ──
    "bulletin-officiel": { type: "officialGazette", ar: "الجريدة الرسمية", fr: "Bulletin officiel", en: "Official Bulletin", aliases: ["bulletinOfficiel"] },
    "bulletin-officiel-conventions": { type: "officialGazette", ar: "نشرة الاتفاقيات الدولية", fr: "Bulletin officiel — Édition des conventions internationales", en: "Official Bulletin — International conventions edition" },

    // ── doc: legally relevant, no particular structure ──
    "avis": { type: "doc", ar: "إعلان", fr: "Avis", en: "Notice" },
    "erratum": { type: "doc", ar: "استدراك", fr: "Erratum", en: "Erratum" },
    "sommaire": { type: "doc", ar: "فهرس", fr: "Sommaire", en: "Summary", aliases: ["summary"] },
    "liste": { type: "doc", ar: "لائحة", fr: "Liste", en: "List", aliases: ["list"] },
    "registre": { type: "doc", ar: "سجل", fr: "Registre", en: "Register", aliases: ["register"] },
    "proces-verbal": { type: "doc", ar: "محضر", fr: "Procès-verbal", en: "Minutes", aliases: ["minutes"] },
    "rapport": { type: "doc", ar: "تقرير", fr: "Rapport", en: "Report", aliases: ["report"] },
    "etude-impact": { type: "doc", ar: "دراسة الأثر", fr: "Étude d'impact", en: "Impact assessment" },
    "ordre-du-jour": { type: "doc", ar: "جدول الأعمال", fr: "Ordre du jour", en: "Agenda", aliases: ["جدول أعمال"] },
    "cahier-des-charges": { type: "doc", ar: "دفتر التحملات", fr: "Cahier des charges", en: "Specifications", aliases: ["cahier de charge", "cahiers de charge"] },
    "texte": { type: "doc", ar: "نص", fr: "Texte", en: "Text", aliases: ["other"] },
} as const satisfies Record<string, Declared>

export type Name = keyof typeof NAMES

export function isName(value: unknown): value is Name {
    return typeof value === "string" && Object.hasOwn(NAMES, value)
}

// The names declared under a type.
export function namesOf(type: DocumentType): Name[] {
    return (Object.keys(NAMES) as Name[]).filter((name) => NAMES[name].type === type)
}

// The bodies whose own numbering a number belongs to (the IRI's actor slot). Slugs as the
// organisation ontology names them (/ontology/organization/ma/<slug>).
export const ACTORS = {
    "chambre-constitutionnelle": { ar: "الغرفة الدستورية بالمجلس الأعلى", fr: "Chambre constitutionnelle de la Cour suprême", en: "Constitutional Chamber of the Supreme Court" },
    "conseil-constitutionnel": { ar: "المجلس الدستوري", fr: "Conseil constitutionnel", en: "Constitutional Council" },
    "cour-constitutionnelle": { ar: "المحكمة الدستورية", fr: "Cour constitutionnelle", en: "Constitutional Court" },
    "chambre-des-representants": { ar: "مجلس النواب", fr: "Chambre des représentants", en: "House of Representatives" },
    "chambre-des-conseillers": { ar: "مجلس المستشارين", fr: "Chambre des conseillers", en: "House of Councillors" },
    "bank-al-maghrib": { ar: "بنك المغرب", fr: "Bank Al-Maghrib", en: "Bank Al-Maghrib" },
    "ammc": { ar: "الهيئة المغربية لسوق الرساميل", fr: "Autorité marocaine du marché des capitaux", en: "Moroccan Capital Market Authority" },
} as const satisfies Record<string, Labels>

export type Actor = keyof typeof ACTORS

export function isActor(value: unknown): value is Actor {
    return typeof value === "string" && Object.hasOwn(ACTORS, value)
}

// ISO 639-2 alpha-3, as the Expression IRI takes it (AKN-NC 4.6.1), from the corpus' own codes.
export const LANGUAGES = { ar: "ara", fr: "fra", en: "eng" } as const

export type Language = keyof typeof LANGUAGES

// ── spellings ─────────────────────────────────────────────────────────────────────────────────

// A spelling reduced to what is compared: lower case, Latin accents off, Arabic harakat and
// tatweel off, hyphens and underscores as spaces, "(نسخ)" (adala's mark of a replaced text) off.
export function fold(value: string): string {
    return value
        .replace(/\(\s*نسخ\s*\)/g, "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[ً-ٰٟـ]/g, "")
        .replace(/[أإآ]/g, "ا")
        .toLowerCase()
        .replace(/[-_\s]+/g, " ")
        .trim()
}

const SPELLINGS: Map<string, Name> = (() => {
    const spellings = new Map<string, Name>()
    for (const [name, declared] of Object.entries(NAMES) as [Name, Declared][]) {
        for (const spelling of [name, declared.ar, declared.fr, ...(declared.aliases ?? [])]) {
            const key = fold(spelling)
            const held = spellings.get(key)
            if (held && held !== name) throw new Error(`vocabulary: "${spelling}" spells both ${held} and ${name}`)
            spellings.set(key, name)
        }
    }
    return spellings
})()

// The name a whole word or phrase spells ("Décret", "مرسوم", "arrete conjoint", "ظهير (نسخ)"),
// or null when it spells none.
export function nameOf(spelling: string): Name | null {
    return SPELLINGS.get(fold(spelling)) ?? null
}

// Longest spellings first, so "قانون تنظيمي" wins over "قانون" and "arrêté conjoint" over "arrêté".
const PREFIXES: [string, Name][] = [...SPELLINGS.entries()].sort(([a], [b]) => b.length - a.length)

// The name a title opens with ("مرسوم رقم 2.22.431 …", "Arrêté du ministre …", "Circulaire n° 5/G/2022"),
// or null. Only whole words count: "قانونية" does not open with "قانون".
export function nameFromTitle(title: string): Name | null {
    const folded = fold(title)
    for (const [spelling, name] of PREFIXES) {
        if (folded === spelling || folded.startsWith(`${spelling} `)) return name
    }
    return null
}

// ── IRIs ──────────────────────────────────────────────────────────────────────────────────────

export interface Work {
    country: string // "ma", or an ISO 3166-2 subdivision "ma-cas"
    type: DocumentType
    name: Name
    actor?: Actor
    date: string // YYYY-MM-DD or YYYY
    number: string | null // the document's own; null when it has none
}

// A document's own number as the IRI carries it: separators kept as dashes, nothing else
// stripped (AKN-NC 5.4.3: "meaningful separations and punctuation are never stripped"); "nn"
// when the document has none (4.5).
export function numberOf(raw: string | null | undefined): string {
    const number = (raw ?? "")
        .trim()
        .replace(/[\s./\\]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-|-$/g, "")
    return number || "nn"
}

const COUNTRY = /^[a-z]{2}(-[a-z0-9]{1,3})?$/
const DATE = /^\d{4}(-\d{2}-\d{2})?$/

// The Work IRI. Throws on what the vocabulary does not declare: a name under another type, an
// unknown actor, a malformed country or date — an IRI is never minted from an undeclared type.
export function workIri(work: Work): string {
    if (!COUNTRY.test(work.country)) throw new Error(`vocabulary: country "${work.country}" is not ISO 3166-1/-2`)
    if (!isType(work.type)) throw new Error(`vocabulary: "${work.type}" is not an Akoma Ntoso document type`)
    if (!isName(work.name)) throw new Error(`vocabulary: "${work.name}" is not a declared name`)
    if (NAMES[work.name].type !== work.type) throw new Error(`vocabulary: ${work.name} is declared under ${NAMES[work.name].type}, not ${work.type}`)
    if (work.actor !== undefined && !isActor(work.actor)) throw new Error(`vocabulary: "${work.actor}" is not a declared actor`)
    if (!DATE.test(work.date)) throw new Error(`vocabulary: date "${work.date}" is neither YYYY-MM-DD nor YYYY`)
    return ["", "akn", work.country, work.type, work.name, ...(work.actor ? [work.actor] : []), work.date, numberOf(work.number)].join("/")
}

// The Expression IRI: the work in a language, at a version — a date, or nothing for the first
// version (the dangling "@" of AKN-NC 4.6.1).
export function expressionIri(work: string, language: Language, version?: string): string {
    return `${work}/${LANGUAGES[language]}@${version ?? ""}`
}

// The Manifestation IRI: the expression in a format (AKN-NC 4.7). `.akn` is the corpus' XML.
export function manifestationIri(expression: string, format = "akn"): string {
    return `${expression}.${format}`
}

// A component of an expression (AKN-NC 4.8.1): `main`, or an attachment's own name.
export function componentIri(expression: string, component = "main"): string {
    return `${expression}/!${component}`
}

// A Work IRI read back. The declared vocabulary is what tells the optional actor slot from the
// number: a segment after the name is an actor only if ACTORS declares it. Null when the IRI is
// not a work of the vocabulary (another country's convention, an undeclared name, an ontology href).
export function parseWorkIri(iri: string): Work | null {
    const parts = iri.split("/").filter(Boolean)
    if (parts[0] !== "akn" || parts.length < 6) return null
    const [, country, type, name, ...rest] = parts as [string, string, string, string, ...string[]]
    if (!COUNTRY.test(country) || !isType(type) || !isName(name) || NAMES[name].type !== type) return null
    const actor = isActor(rest[0]) ? (rest.shift() as Actor) : undefined
    const [date, number] = rest
    if (!date || !DATE.test(date) || !number || rest.length !== 2) return null
    return { country, type, name, ...(actor ? { actor } : {}), date, number: number === "nn" ? null : number }
}
