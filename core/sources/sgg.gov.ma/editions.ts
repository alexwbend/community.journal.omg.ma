// The editions of the Bulletin officiel acquired from sgg.gov.ma, and where each issue's PDF is kept.
// Plain TypeScript with no Bun API: the api (Node) imports it too.

// Each edition is listed by its own module on sgg.gov.ma (the table its page loads through
// AjaxMethod). The French page also lists the international conventions edition (module 3076),
// which is not acquired.
export const EDITIONS = {
    ar: { label: "النشرة العامة", path: "/arabe", moduleid: "3111", tabid: "847" },
    fr: { label: "Édition de traduction officielle", path: "", moduleid: "2873", tabid: "775" },
} as const

export type Language = keyof typeof EDITIONS

export const LANGUAGES = Object.keys(EDITIONS) as Language[]

export function isLanguage(value: unknown): value is Language {
    return typeof value === "string" && value in EDITIONS
}

// R2 key of an issue's PDF: `ar/7559.pdf`, `fr/7554-bis.pdf`. This layout is the interface other
// projects (digits.solutions) read the gazette through.
export function key(language: Language, number: string): string {
    return `${language}/${number}.pdf`
}
