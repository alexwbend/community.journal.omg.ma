// An act cut where the law cuts it: the Akoma Ntoso document read by its articles, so a passage
// is an article with its eId - what an answer cites and where a link lands - not a window of
// de-tagged words. Pure: the documents are the corpus's own, gate-kept, so the cut is a scan of
// their tags, not a parse of arbitrary XML.

export interface Article {
    eId: string
    // The element as printed: its number ("المادة 3", "Article 3"), its heading, or its eId.
    label: string
    text: string
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

// The words of a fragment, out of its tags.
export function words(xml: string): string {
    return xml
        .replace(/<[^>]+>/g, " ")
        .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
            if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? entity
            const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
        })
        .replace(/\s+/g, " ")
        .trim()
}

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// The element an opening tag begins: from the tag at `start` to its own closing tag, elements of
// the same name nested inside it counted. Null when the document ends before it closes.
function span(xml: string, start: number, open: string, name: string): { inner: string; end: number } | null {
    const from = start + open.length
    if (open.endsWith("/>")) return { inner: "", end: from }
    const tags = new RegExp(`<(/?)${escaped(name)}(?=[\\s>/])[^>]*>`, "g")
    tags.lastIndex = from
    let depth = 1
    for (let tag = tags.exec(xml); tag; tag = tags.exec(xml)) {
        if (tag[1]) depth -= 1
        else if (!tag[0].endsWith("/>")) depth += 1
        if (depth === 0) return { inner: xml.slice(from, tag.index), end: tag.index + tag[0].length }
    }
    return null
}

// The first child-ish element of that name inside a fragment, as words.
function first(inner: string, name: string): string {
    const found = new RegExp(`<${name}(?=[\\s>])[^>]*>([\\s\\S]*?)</${name}>`).exec(inner)
    return found ? words(found[1]!) : ""
}

function article(eId: string, inner: string): Article {
    // The number and heading are the element's own when they open it; a quoted structure further
    // in has its own, and must not name its host.
    const head = inner.slice(0, 600)
    const label = first(head, "num") || first(head, "heading") || eId
    return { eId, label: label.slice(0, 120), text: words(inner) }
}

// One element of the act by its eId - an article, a paragraph, a chapter. An attachment's
// element is spelled `att_1__art_1` by the act's rules companion and `art_1` by some documents:
// either finds it.
export function elementOf(xml: string, eId: string): Article | null {
    for (const id of [eId, eId.replace(/^att_\d+__/, "")]) {
        const open = new RegExp(`<([A-Za-z][\\w:.-]*)(?=[\\s>/])[^>]*\\beId="${escaped(id)}"[^>]*>`).exec(xml)
        if (!open) continue
        const found = span(xml, open.index, open[0], open[1]!)
        if (found) return article(eId, found.inner)
    }
    return null
}

// The act's own articles, in document order. An article quoted inside another (an amendment's
// new text) is part of the article that quotes it, not one of the act's.
export function articles(xml: string): Article[] {
    const found: Article[] = []
    const opens = /<article(?=[\s>/])[^>]*\beId="([^"]+)"[^>]*>/g
    let end = 0
    for (let open = opens.exec(xml); open; open = opens.exec(xml)) {
        if (open.index < end) continue
        const element = span(xml, open.index, open[0], "article")
        if (!element) continue
        end = element.end
        const cut = article(open[1]!, element.inner)
        if (cut.text) found.push(cut)
    }
    return found
}

// The words of a question worth looking for in an article.
export function wanted(question: string): string[] {
    return [
        ...new Set(
            question
                .split(/[\s،,]+/)
                .map((word) => word.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase())
                .filter((word) => word.length >= 3),
        ),
    ]
}

function score(text: string, sought: readonly string[]): number {
    const lower = text.toLowerCase()
    let total = 0
    for (const word of sought) {
        let at = lower.indexOf(word)
        for (let count = 0; at !== -1 && count < 3; count++) {
            total += 1
            at = lower.indexOf(word, at + word.length)
        }
    }
    return total
}

// The articles a question is shown, within what the prompt can carry: all of them when they
// fit; else the ones that hold the question's words, best first; else the act's opening - and
// always back in the document's order, so the model reads the act as it is written.
export function pick(all: readonly Article[], question: string, budget: number, cap: number): Article[] {
    const size = (entry: Article) => entry.text.length + entry.label.length
    if (all.length <= cap && all.reduce((sum, entry) => sum + size(entry), 0) <= budget) return [...all]
    const sought = wanted(question)
    const ranked = all.map((entry, index) => ({ entry, index, score: score(`${entry.label} ${entry.text}`, sought) }))
    const matching = ranked.filter((candidate) => candidate.score > 0).sort((left, right) => right.score - left.score || left.index - right.index)
    const order = matching.length ? matching : ranked
    const kept: typeof ranked = []
    let carried = 0
    for (const candidate of order) {
        if (kept.length >= cap) break
        const weight = size(candidate.entry)
        // An article too long for what is left is passed over, unless nothing is kept yet: the
        // caller trims the one it gets.
        if (carried + weight > budget && kept.length > 0) continue
        kept.push(candidate)
        carried += weight
        if (carried >= budget) break
    }
    return kept.sort((left, right) => left.index - right.index).map((candidate) => candidate.entry)
}
