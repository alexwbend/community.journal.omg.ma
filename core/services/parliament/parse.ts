// The vocabulary of the parliamentary works and their documents, and the parsing helpers the
// three parliamentary sources (sources/chambredesrepresentants.ma, sources/chambredesconseillers.ma,
// sources/parlement.ma) share. Pure: nothing here reads the database, storage or network, so its
// tests (parse.test.ts) run anywhere. The kind words come from the sites' own listings — the
// nature filter of chambredesrepresentants.ma's archive names this very vocabulary.
export const WORK_KINDS = [
    "bill", // مشروع قانون
    "organic-bill", // مشروع قانون تنظيمي
    "framework-bill", // مشروع قانون إطار
    "decree-bill", // مشروع مرسوم بقانون
    "proposal", // مقترح قانون
    "organic-proposal", // مقترح قانون تنظيمي
    "framework-proposal", // مقترح قانون إطار
    "debates", // a chamber's debates series (parlement.ma)
] as const
export type WorkKind = (typeof WORK_KINDS)[number]

export const DOCUMENT_KINDS = ["tabled", "referred", "amended", "committee-report", "adopted", "debates"] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

// The reading a document belongs to, when the site groups a work's documents by readings.
export function readingOf(heading: string): number | null {
    if (/القراءة\s*ال[أا]ولى/.test(heading)) return 1
    if (/القراءة\s*الثانية/.test(heading)) return 2
    if (/القراءة\s*الثالثة/.test(heading)) return 3
    return null
}

// The work's kind, from its title as listed. The order matters: the specific phrases before the
// generic ones (a "مشروع قانون تنظيمي" is not a plain "مشروع قانون"). Null when the title names
// no known kind of work.
export function workKindOf(title: string): WorkKind | null {
    if (/مشروع\s+مرسوم\s+بقانون/.test(title)) return "decree-bill"
    if (/(?:مشروع|مقترح)\s+قانون\s*[- ]*\s*إطار/.test(title)) return title.startsWith("مقترح") ? "framework-proposal" : "framework-bill"
    if (/مشروع\s+قانون\s*تنظيمي/.test(title)) return "organic-bill"
    if (/مقترح\s+قانون\s*تنظيمي/.test(title)) return "organic-proposal"
    if (/مشروع\s+(?:قانون|مرسوم)/.test(title)) return "bill"
    if (/مقترح\s+قانون/.test(title)) return "proposal"
    return null
}

// The work's own number, when its title carries one: the li n number the two chambers prefix
// their texts with ("مشروع قانون رقم 60.26", "مشروع مرسوم بقانون رقم 2.25.302"). Only the رقم
// right after the kind of text counts — a number named later in the title is another text the
// work changes (مقترح قانون بتغيير المادة X من القانون رقم Y cites Y, and carries no number of
// its own in the title). Null when the title carries none.
export function workNumberOf(title: string): string | null {
    const match = title.match(/(?:مشروع|مقترح)[^،؛.]{0,24}?رقم\s*(\d[\d.]*)/)
    return match?.[1]?.replace(/\.$/, "") ?? null
}

// The kind of a document in a work's process, from the site's own label for it. The sites'
// labels are prose, so the order matters (a committee report label may also say معدلة).
// Null when the label matches none of the vocabulary.
export function documentKindOf(label: string): DocumentKind | null {
    if (/تقرير/.test(label)) return "committee-report"
    if (/كما\s+وافق عليه|كما\s+صادق عليه|صادق عليه|المعتمد/.test(label)) return "adopted"
    if (/معدل|محي[نّ]ن/.test(label)) return "amended"
    if (/كما\s+أودع/.test(label)) return "tabled"
    if (/كما\s+أحيل/.test(label)) return "referred"
    return null
}

// The months as the chambers write them: Morocco's own names (شتنبر, غشت) beside the standard
// ones (سبتمبر, نونبر is Moroccan, نوفمبر standard), all the spellings the sites use.
const MONTHS: Record<string, number> = {
    "يناير": 1, "جانفي": 1,
    "فبراير": 2, "فيفري": 2,
    "مارس": 3,
    "أبريل": 4, "ابريل": 4,
    "ماي": 5, "مايو": 5,
    "يونيو": 6, "يونيه": 6,
    "يوليوز": 7, "يوليو": 7,
    "غشت": 8,
    "شتنبر": 9, "سبتمبر": 9,
    "أكتوبر": 10, "اكتوبر": 10,
    "نونبر": 11, "نوفمبر": 11,
    "دجنبر": 12, "ديسمبر": 12,
}
const MONTH_PATTERN = Object.keys(MONTHS).join("|")

// A date as the chambers write it in their prose, Arabic month names ("السبت 14 نونبر 2026").
// Dates are read at UTC midnight. Null when the text holds no such date.
export function parseArabicDate(text: string): Date | null {
    const match = text.match(new RegExp(`(\\d{1,2})\\s*(?:\\u200f|\\u200e)?\\s*(${MONTH_PATTERN})\\s*(\\d{4})`))
    if (!match) return null
    const day = Number(match[1])
    const month = MONTHS[match[2]!]!
    const year = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    return new Date(Date.UTC(year, month - 1, day))
}

// An ISO date as the sites' listings show them ("2026-02-03"). Null when none.
export function parseIsoDate(text: string): Date | null {
    const match = text.match(/(\d{4})-(\d{2})-(\d{2})/)
    if (!match) return null
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

// Visible text of an HTML fragment: tags stripped, entities decoded, whitespace collapsed.
// The sites publish Arabic HTML with &nbsp; and stray line breaks; seeing a label as a reader
// does not requires both.
export function textOf(html: string): string {
    return html
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
        .replace(/\s+/g, " ")
        .trim()
}

// Whether a URL the listing linked is a document file to archive (a PDF, a Word file, anything
// the sites park under their files folder) — as opposed to a page of the site itself.
export function isDocumentUrl(url: URL): boolean {
    const path = url.pathname.toLowerCase()
    if (/\.(png|jpe?g|gif|svg|webp|css|js|ico|mp3|mp4)($|\?)/.test(path)) return false
    if (/\.(pdf|docx?|docm|rtf|txt|zip|xlsx?)($|\?)/.test(path)) return true
    return path.includes("/sites/default/files/")
}

// The extension of a document's URL, as it names the file in R2 (keyOf): parlement.ma's and the
// chambers' documents are PDFs; anything exotic keeps its own extension, and what carries none
// reads as one.
export function extensionOf(url: string): string {
    const match = url.match(/\.([a-z0-9]{2,5})(?:$|[?#])/i)
    return match?.[1]!.toLowerCase() ?? "pdf"
}
