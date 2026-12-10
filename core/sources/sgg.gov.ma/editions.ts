// The editions of the Bulletin officiel acquired from sgg.gov.ma, and where each issue's PDF is kept.
// Plain TypeScript with no Bun API: the api (Node) imports it too.

// An edition's key is its identity: the value of `Issue.language` (schema.prisma) and the R2 prefix
// its issues' PDFs are kept under — `<key>/<number>.pdf` (below), the layout other projects
// (digits.solutions) read the gazette through. The schema identifies an issue as (language, number),
// and a number identifies an issue only within its edition, so two editions share their numbers
// only if their keys differ. This is the modelling decision of adding the conventions editions:
//
//   An `edition` dimension beside `language` in the issue identity was not taken. It would have
//   rewritten the key of every model (Issue, Page, Entry, Text, Flag, AknDocument, Ref, RuleDocument),
//   the api that serves those keys and the R2 layout the other projects already read, while the
//   column the schema already reserves for the edition settles the same collision by its value:
//   further EDITIONS entries with keys no other edition holds.
//
// The two general editions keep the bare language codes `ar` and `fr` — the keys the corpus launched
// with: their stored issues, the `ar/` and `fr/` prefixes in R2 and everything that names a language
// (the api, the SPA) are unchanged, and each new edition takes a qualified key. The conventions
// editions publish their own numbering from no 1 (December 2018), which collides with the general
// editions' (1913–, no 7565 and up) in the (language, number) space, so they are editions
// `ar-conventions` and `fr-conventions`: keys of their own, PDFs under
// `ar-conventions/<number>.pdf` and `fr-conventions/<number>.pdf` — keys that cannot collide with
// `ar/` or `fr/`.
//
// Two vocabularies read this table. The acquisition passes speak of editions — every key in it,
// iterated through `EDITION_KEYS`: a listing or an archive pass reconciles whatever EDITIONS
// lists, and the sgg.gov.ma DAG runs them for all of it without naming one. The api and the
// enrichment stages speak of `Language` — the bare keys, the general editions alone: their
// language-keyed tables (the explorer's editions, the index grammar, the vision prompts) state
// what they know how to read, so `LANGUAGES` and `isLanguage` answer exactly those, and what holds
// a new edition's data compares against them by its own tests (`language === "ar"`), never by
// equality with a qualified key. A later stage that reads the conventions editions widens its
// own tables — the corpus keeps its key layout and its identity untouched.
//
// Each edition is listed by its own module on sgg.gov.ma — the table its page loads through the
// tab's AjaxMethod, addressed by `moduleid` and `tabid`, referred to `path` — the conventions
// editions by the same pages as the general edition of their language.
export const EDITIONS = {
    ar: { label: "النشرة العامة", path: "/arabe", moduleid: "3111", tabid: "847" },
    fr: { label: "Édition de traduction officielle", path: "", moduleid: "2873", tabid: "775" },
    // The international conventions edition in its two languages ("نشرة الاتفاقيات الدولية" /
    // "Édition des conventions internationales"), listed by the same pages as the general editions.
    // Since 2018 the general editions carry only a ratified treaty's ratification law; the treaty
    // text itself — what makes it opposable (décret 2-00-376, art. 121 of the Constitution) — is
    // published here, its own numbered series from no 1, December 2018, irregular cadence.
    "ar-conventions": { label: "نشرة الاتفاقيات الدولية", path: "/arabe", moduleid: "3110", tabid: "847" },
    "fr-conventions": { label: "Édition des conventions internationales", path: "", moduleid: "3076", tabid: "797" },
} as const

// Every edition EDITIONS acquires: the acquisition passes iterate it. Each key is one edition's
// alone and holds no "/" (of `key()` below), so no edition reads another's key space.
export type Edition = keyof typeof EDITIONS

export const EDITION_KEYS = Object.keys(EDITIONS) as Edition[]

export function isEdition(value: unknown): value is Edition {
    return typeof value === "string" && value in EDITIONS
}

// The general editions, named by their languages. The api and the enrichment stages speak of these
// alone (see above): the values LANGUAGES lists and isLanguage accepts.
export type Language = Extract<Edition, "ar" | "fr">

export const LANGUAGES: Language[] = ["ar", "fr"]

export function isLanguage(value: unknown): value is Language {
    return value === "ar" || value === "fr"
}

// The language an edition's texts are read as. The edition key stays the identity everywhere it
// is used as one — Issue.language, the R2 prefix of its PDFs, every database query and cache
// subject keyed by them: ar/1 and ar-conventions/1 are different issues. This mapping is for the
// linguistic decisions a stage makes about an edition's texts only: whether a page's layer reads
// as text (services/pages/readable), how its lines are rebuilt (services/pages/lines), the
// language of the vision prompt, and the grammar's reading of an index. Each conventions
// edition is read as the general edition of its language: it prints the same Arabic or French.
const LANGUAGE_OF: Record<Edition, Language> = {
    ar: "ar",
    fr: "fr",
    "ar-conventions": "ar",
    "fr-conventions": "fr",
}

export function languageOf(edition: Edition): Language {
    return LANGUAGE_OF[edition]
}

// R2 key of an issue's PDF: `ar/7559.pdf`, `fr/7554-bis.pdf`. This layout is the interface other
// projects (digits.solutions) read the gazette through.
export function key(edition: Edition, number: string): string {
    return `${edition}/${number}.pdf`
}
