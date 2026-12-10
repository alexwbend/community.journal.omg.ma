// The notes-circulaires listing as www.tax.gov.ma serves it, parsed into Listed rows. Pure:
// no database, no network (the pass, index.ts, does the fetching and reconciling).
import { decod, stripLine, type Listed } from "../shared/regulators"
import { PORTAL, SITE } from "./portal"

// The entities the page's titles carry beyond what stripLine decodes (&deg;, &rsquo;, ...).
const NAMED: Record<string, string> = {
    deg: "°",
    rsquo: "’",
    lsquo: "‘",
    ndash: "–",
    mdash: "—",
    hellip: "…",
    laquo: "«",
    raquo: "»",
    eacute: "é",
    egrave: "è",
    agrave: "à",
    ccedil: "ç",
    ocirc: "ô",
    icirc: "î",
    ucirc: "û",
    acirc: "â",
    euml: "ë",
    iuml: "ï",
    uuml: "ü",
    ouml: "ö",
    auml: "ä",
}

// One row's text: tags and the known entities out, inner space collapsed.
function clean(fragment: string): string {
    return decode(stripLine(fragment))
}

function decode(text: string): string {
    const point = (value: number, raw: string) =>
        Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : raw
    return text
        .replace(/&#x([0-9a-f]+);/gi, (raw, hex: string) => point(parseInt(hex, 16), raw))
        .replace(/&#(\d+);/g, (raw, dec: string) => point(Number(dec), raw))
        .replace(/&([a-z]+);/gi, (raw, name: string) => NAMED[name.toLowerCase()] ?? raw)
}

// The page's dates: "22 janv. 2021", "2 mars 2020", "27 févr. 2026" (French abbreviations,
// often absent). A date is the listing's day, so it is taken at UTC midnight.
const MONTHS: Record<string, number> = {
    janv: 1,
    jan: 1,
    fev: 2,
    mars: 3,
    avr: 4,
    mai: 5,
    juin: 6,
    juil: 7,
    aout: 8,
    sept: 9,
    oct: 10,
    nov: 11,
    dec: 12,
}

function parseDate(text: string): Date | undefined {
    const match = text.match(/^(\d{1,2})\s+([^\s]+)\s+(\d{4})$/)
    if (!match) return undefined
    const month = MONTHS[normalize(match[2]!)]
    if (!month) return undefined
    return new Date(Date.UTC(Number(match[3]), month - 1, Number(match[1])))
}

function normalize(word: string): string {
    return word
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\./g, "")
}

// The page as the portal writes it: each document is a `div.decrets` row (description, date,
// file link) under the `h3` heading of its section. Walking headings and rows in document
// order keeps each row under its own section; a heading always precedes its rows.
export function parse(html: string): Listed[] {
    const listed: Listed[] = []
    let section: string | undefined
    const pattern = /<h3[^>]*>([\s\S]*?)<\/h3>|<div class="decrets">([\s\S]*?)<\/div>\s*<\/div>/gi
    for (const match of html.matchAll(pattern)) {
        if (match[1] !== undefined) {
            section = clean(match[1]) || section
            continue
        }
        const block = match[2]!
        const title = clean(block.match(/<div class="description">([\s\S]*?)<\/div>/)?.[1] ?? "")
        const href = block.match(/href="([^"]+)"/)?.[1]
        if (!title || !href) {
            console.warn(`regulators ${PORTAL}: a row without a title or a file; skipped`)
            continue
        }
        const url = new URL(href.replaceAll("&amp;", "&"), SITE).toString()
        const date = parseDate(clean(block.match(/<div class="date">([\s\S]*?)<\/div>/)?.[1] ?? ""))
        listed.push({ id: decod(new URL(url).pathname), title, section, date, url })
    }
    return listed
}

// The F5 BIG-IP automation defense: a tiny page that is nothing but the f5_cspm script, with
// no listing row. Its latency cookie is never computed here (the issue forbids defeating it).
export function challenge(html: string): boolean {
    return /<script id="f5_cspm">/i.test(html) && !/class="decrets"/.test(html)
}
