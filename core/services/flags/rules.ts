// The rules of the Flag model, as data: every code a stage raises, with the subject kind it is
// raised on, the stage that raises it, its severity, and a one-line meaning. The api serves this
// table (/flags/rules), and the backoffice and OpenAPI read the codes and severities from there;
// the codes' i18n keys are the codes (backoffice.flags.codes.<code>).
//
// Severity (decided 2026-12-01):
//   serious  the datum cannot be trusted; the explorer hides the entry or text until it is resolved
//   warning  probably a misread; shown, marked
//   note     informational, no action
export type Severity = "serious" | "warning" | "note"
export type SubjectKind = "entry" | "text" // one flag model for both; later "issue"
export type Stage = "index" | "texts" | "location" | "crosscheck"

export interface Rule {
    code: string
    subject: SubjectKind
    stage: Stage
    severity: Severity
    meaning: string
}

export const RULES: readonly Rule[] = [
    // The verification of an issue's index (services/index/verify.ts): entry codes, stage index.
    { code: "type-unknown", subject: "entry", stage: "index", severity: "warning", meaning: "The type is empty or not in the vocabulary." },
    { code: "number-missing", subject: "entry", stage: "index", severity: "warning", meaning: "A type that is numbered has no number." },
    { code: "number-shape", subject: "entry", stage: "index", severity: "warning", meaning: "The number is not shaped as its type reads." },
    { code: "number-year", subject: "entry", stage: "index", severity: "note", meaning: "The number's year is more than a year from the text's date: often a legitimate number." },
    { code: "date-missing", subject: "entry", stage: "index", severity: "warning", meaning: "A type that is numbered has no date." },
    { code: "date-after-issue", subject: "entry", stage: "index", severity: "serious", meaning: "The text is dated after the issue that publishes it." },
    { code: "date-too-old", subject: "entry", stage: "index", severity: "note", meaning: "The text is more than three years older than its issue: often a legitimate reference." },
    { code: "page-outside", subject: "entry", stage: "index", severity: "serious", meaning: "The start page is outside the issue's printed pages." },
    { code: "page-backwards", subject: "entry", stage: "index", severity: "warning", meaning: "The start page is before the previous entry's: the index is in body order." },
    { code: "page-range", subject: "entry", stage: "index", severity: "serious", meaning: "The end page is before the start page." },
    { code: "title-missing", subject: "entry", stage: "index", severity: "warning", meaning: "The index line has no title." },
    // What the location enricher found against the body (enrichers/location.ts).
    { code: "page-unconfirmed", subject: "entry", stage: "location", severity: "warning", meaning: "The start page reads as text but shows no heading for the entry." },
    { code: "page-unknown", subject: "text", stage: "location", severity: "note", meaning: "Nothing tells where the text starts: no page numbers, and nothing to search by." },
    { code: "page-outside-pdf", subject: "text", stage: "location", severity: "serious", meaning: "The index's page is not in the issue at all." },
    { code: "offset", subject: "text", stage: "location", severity: "note", meaning: "The printed page became a PDF page in an uncertain way (service/location's offset-*)." },
    { code: "start-on-previous-page", subject: "text", stage: "location", severity: "warning", meaning: "The title closes the page before: the body starts on the next." },
    { code: "heading-on-page", subject: "text", stage: "location", severity: "note", meaning: "The heading shows on another page; the given page stays, in doubt." },
    // The checks digits.solutions' texts carried (sources/digits.solutions/texts-map.ts): text codes,
    // stage texts. The seed imports them as they were; an extraction of our own replaces them.
    { code: "title-block-missing", subject: "text", stage: "texts", severity: "warning", meaning: "The extracted body opens after the title block (or with no first page, the given pages give none)." },
    { code: "opening-unusual", subject: "text", stage: "texts", severity: "warning", meaning: "The first words do not open like a Moroccan legal text." },
    { code: "closing-missing", subject: "text", stage: "texts", severity: "warning", meaning: "The last words of the text are not a closing formula." },
    { code: "image-pages", subject: "text", stage: "texts", severity: "note", meaning: "The text runs over pages printed as images." },
    { code: "pdf-pages-invalid", subject: "text", stage: "texts", severity: "serious", meaning: "The PDF pages make no range (outside, backwards, or unknown)." },
    { code: "printed-pages-differ", subject: "text", stage: "texts", severity: "warning", meaning: "The extracted text's pages do not match the index's." },
    // A free note digits.solutions wrote about an extraction (other:<note>): the note goes to detail.
    { code: "other", subject: "text", stage: "texts", severity: "note", meaning: "A free note about the extraction (in detail)." },
    // The cross-check against adala.justice.gov.ma's consolidated reading of the same law
    // (enrichers/crosscheck.ts): text codes, stage crosscheck.
    { code: "adala-opening-differs", subject: "text", stage: "crosscheck", severity: "warning", meaning: "The body's opening words do not match adala.justice.gov.ma's consolidated reading of the same law number." },
    { code: "adala-unread", subject: "text", stage: "crosscheck", severity: "note", meaning: "The cross-check could not read the matched adala.justice.gov.ma version: the PDF is not in storage, or has no readable text layer." },
] as const

export const CODES = RULES.map((rule) => rule.code)

// The severities ordered for display (and their option lists): serious first, notes last.
export const SEVERITIES: readonly Severity[] = ["serious", "warning", "note"]

// The codes a kind of subject can carry, for validating filters and options.
export const codes = (subject: SubjectKind): readonly string[] => RULES.filter((rule) => rule.subject === subject).map((rule) => rule.code)

const byCode: ReadonlyMap<string, Rule> = new Map(RULES.map((rule) => [rule.code, rule]))

export function rule(code: string): Rule | undefined {
    return byCode.get(code)
}
