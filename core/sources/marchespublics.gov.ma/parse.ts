// Reads the HTML served at the Veille juridique & réglementaire page (LISTING_URL, documents.ts):
// the page has no API behind it, only this one static listing — sections (`<h2>`), and within each
// the document entries (`<p>`), every entry a description of one instrument followed by the links to
// its language versions (Version.Ar, Version.Fr, Version.En), each a PDF under download/pdf/.
//
// The parses are narrow on purpose: only the shapes the portal serves today, and anything else
// fails as a hard error instead of being quietly skipped — a lost document is worse than a failed
// pass (Dagu shows it). An entry without a PDF link is prose around them (the page's own intro); a
// section without entries, or a page without sections, is the shape changing and also fails loudly.
import { LISTING_URL, type Language } from "./documents"

// What one entry of one section lists: the instrument as the portal describes it, and the files.
export interface ListedEntry {
    section: string // the section's own heading, as listed ("Cahiers de charge", ...)
    position: number // 1-based position of the entry within its section, from the top
    title: string // the entry's description of the instrument, as listed
    files: { name: string; language: Language; url: string }[] // the entry's PDFs, as listed
}

// A link's label names its version; the portal writes it "Version.Ar".
function language(label: string): Language {
    const match = label.trim().match(/^Version\.(Ar|Fr|En)$/)
    if (!match) throw new Error(`unknown version label: ${JSON.stringify(label)}`)
    return match[1]!.toLowerCase() as Language
}

// A link is not the entry's description: whole anchors, label included, leave the text after they
// are stripped. Also undoes the entities the page uses, and collapses the whitespace.
function plain(html: string): string {
    const text = html
        .replace(/<a\b[^>]*>.*?<\/a>/gs, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#0?39;|&apos;|&rsquo;/gi, "'")
    return text.replace(/\s+/g, " ").trim()
}

export function parseListing(html: string, listingUrl = LISTING_URL): ListedEntry[] {
    const sections = [...html.matchAll(/<h2\b[^>]*>(.*?)<\/h2>/gs)]
    if (!sections.length) throw new Error("no sections (h2) — the listing page's shape changed")

    const entries: ListedEntry[] = []
    for (let i = 0; i < sections.length; i++) {
        const section = plain(sections[i]![1]!)
        const body = html.slice(sections[i]!.index! + sections[i]![0]!.length, sections[i + 1]?.index ?? html.length)
        let position = 0
        for (const paragraph of body.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)) {
            const files: ListedEntry["files"] = []
            for (const anchor of paragraph[1]!.matchAll(/<a\b[^>]*>(.*?)<\/a>/gs)) {
                const href = anchor[0]!.match(/href="([^"]*)"/)?.[1]
                if (href === undefined) throw new Error(`a link without href in "${section}"`)
                const match = href.match(/^download\/pdf\/(.+)\.pdf$/)
                if (!match) {
                    if (href.endsWith(".pdf") || /\.(pdf|zip|docx?|xlsx?)$/i.test(href) || anchor[1]!.includes("Version."))
                        throw new Error(`a document linked outside download/pdf/: ${href} in "${section}"`)
                    throw new Error(`a link that is not a document: ${href} in "${section}"`)
                }
                files.push({ name: match[1]!, language: language(anchor[1]!), url: new URL(href, listingUrl).toString() })
            }
            if (!files.length) continue // prose around the entries (the page's own intro)
            position++
            entries.push({ section, position, files, title: plain(paragraph[1]!) })
        }
    }
    if (!entries.length) throw new Error("no listed document — the listing page's shape changed")
    return entries
}
