// Stage 2, structure: pages of lines → the issue's index and the texts it publishes.
//
// The index (فهرست) opens the issue: each entry is a text's title followed by a leader and the gazette page it
// starts on. Titles there are set in a regular font and extract cleanly, while the headings in the content use
// a decorative font whose glyphs do not all map back to text; their numbers do. So each entry is located in the
// content by its text number (2193.26, 2.26.819, 1.26.91…) inside a bold heading, searching from its page on,
// and falls back to the top of its page. A text runs until the next one begins.
import type { Line, Page } from "./layout";

export interface Entry {
    title: string;
    page?: number; // gazette page the text starts on, when the index gives it
    number?: string; // the text's own number, when its title carries one
}

export interface Paragraph {
    text: string;
    page: number; // gazette page
    heading: boolean; // set in bold: an article heading or a title line
}

export interface Text {
    entry: Entry;
    located: "number" | "page" | "order"; // how the start of the text was found in the content
    paragraphs: Paragraph[];
}

export interface Structure {
    index: Entry[];
    texts: Text[];
    pages: { index: number[]; content: number[] }; // physical pages
    warnings: string[];
}

// An index entry ends with a leader (……) and the gazette page it starts on. The page number may sit on the same
// line, alone on the next one, or be missing.
const LEADER = /\.{3,}/;
const TRAILING_PAGE = /(?:\s*\.{2,})?\s*(\d{3,5})$/;
const TEXT_NUMBER = /\d+(?:\.\d+)+/;

function parseIndex(pages: Page[]): { entries: Entry[]; indexPages: number[] } {
    const first = pages[0]?.gazette ?? 0;
    const last = pages.at(-1)?.gazette ?? Number.POSITIVE_INFINITY;
    const plausible = (value: number) => value >= first && value <= last;
    const isEnd = (line: Line) => {
        const page = line.text.match(TRAILING_PAGE);
        return LEADER.test(line.text) || (page !== null && plausible(Number(page[1])) && line.text.length > page[0].length);
    };

    // The index opens the issue (فهرست on its first page) and runs while pages carry entries.
    if (!pages[0]?.lines.some((line) => line.text.includes("فهرست"))) return { entries: [], indexPages: [] };
    const indexPages: number[] = [pages[0].number];
    for (const page of pages.slice(1)) {
        if (page.lines.filter(isEnd).length < 2) break;
        indexPages.push(page.number);
    }

    const entries: Entry[] = [];
    let pending: string[] = [];
    for (const page of pages.filter((page) => indexPages.includes(page.number))) {
        for (const line of page.lines) {
            if (line.bold) {
                pending = []; // masthead and section headings: not part of an entry
                continue;
            }
            if (/^(فهرست|صفحة)$/.test(line.text)) continue;
            // A page number alone on its line closes the entry being read, or completes the one before it.
            if (/^\d{3,5}$/.test(line.text) && plausible(Number(line.text))) {
                const title = pending.join(" ").replace(/\.{2,}/g, "").replace(/\s+/g, " ").trim();
                if (title) {
                    entries.push({ title, page: Number(line.text), number: title.match(TEXT_NUMBER)?.[0] });
                    pending = [];
                } else {
                    const previous = entries.at(-1);
                    if (previous && previous.page === undefined) previous.page = Number(line.text);
                }
                continue;
            }
            if (!isEnd(line)) {
                pending.push(line.text);
                continue;
            }
            const page = line.text.match(TRAILING_PAGE);
            const target = page && plausible(Number(page[1])) ? Number(page[1]) : undefined;
            const text = target !== undefined ? line.text.slice(0, page!.index) : line.text;
            const title = [...pending, text].join(" ").replace(/\.{2,}/g, "").replace(/\s+/g, " ").trim();
            if (title) entries.push({ title, page: target, number: title.match(TEXT_NUMBER)?.[0] });
            pending = [];
        }
    }
    return { entries, indexPages };
}

// Lines into paragraphs. In a right-to-left column a line that stops short of the column's left edge ends its
// paragraph; bold lines stand on their own.
function paragraphs(lines: Line[], gazettePage: (physical: number) => number): Paragraph[] {
    const edges = new Map<string, number>();
    for (const line of lines) {
        const key = `${line.page}/${line.column}`;
        edges.set(key, Math.min(edges.get(key) ?? Number.POSITIVE_INFINITY, line.left));
    }

    const result: Paragraph[] = [];
    let current: Line[] = [];
    const flush = () => {
        if (current.length === 0) return;
        result.push({
            text: current.map((line) => line.text).join(" ").replace(/\s+/g, " ").trim(),
            page: gazettePage(current[0]!.page),
            heading: current[0]!.bold,
        });
        current = [];
    };
    for (const line of lines) {
        if (line.bold !== (current[0]?.bold ?? line.bold)) flush();
        current.push(line);
        const edge = edges.get(`${line.page}/${line.column}`)!;
        if (line.bold || line.left - edge > 12) flush();
    }
    flush();
    return result;
}

export default function structure(pages: Page[]): Structure {
    const warnings: string[] = [];
    const parsed = parseIndex(pages);
    const entries = parsed.entries;
    // Without an index the whole issue is one text, read from its first page.
    const indexPages = entries.length > 0 ? parsed.indexPages : [];
    if (entries.length === 0) {
        warnings.push("no index entries found: the issue is kept as a single text");
        entries.push({ title: "" });
    }

    const contentPages = pages.filter((page) => !indexPages.includes(page.number));
    const lines = contentPages.flatMap((page) => page.lines.map((line) => ({ line, gazette: page.gazette ?? page.number })));
    const gazettePage = (physical: number) => pages[physical - 1]?.gazette ?? physical;

    // Where each entry's text starts in `lines`, searching forward from the previous one.
    const starts: { index: number; located: Text["located"] }[] = [];
    let cursor = 0;
    for (const entry of entries) {
        const label = entry.number ?? entry.title.slice(0, 40);
        const from = entry.page ?? 0;
        let located: Text["located"] = "number";
        let found = -1;
        if (entry.number) {
            found = lines.findIndex((item, index) => index >= cursor && item.gazette >= from && item.line.bold && item.line.text.includes(entry.number!));
        }
        if (found < 0 && entry.page !== undefined) {
            located = "page";
            found = lines.findIndex((item, index) => index >= cursor && item.gazette >= from);
            warnings.push(`${label}: heading not found, starts at the top of page ${entry.page}`);
        }
        if (found < 0) {
            // Neither number nor page: the text follows the previous one.
            located = "order";
            found = Math.min(lines.length, starts.length > 0 ? cursor + 1 : 0);
            warnings.push(`${label}: not located, taken to follow the previous text`);
        }
        // A heading begins with the bold lines just above the one carrying the number.
        while (located === "number" && found > cursor && lines[found - 1]!.line.bold) found--;
        starts.push({ index: found, located });
        cursor = found;
    }

    const texts: Text[] = entries.map((entry, i) => {
        const from = starts[i]!.index;
        const to = starts[i + 1]?.index ?? lines.length;
        const body = lines.slice(from, to).map((item) => item.line);
        // Leading bold lines are the (garbled) heading, replaced by the index title. Trailing bold lines are the
        // next section's heading.
        while (body[0]?.bold) body.shift();
        while (body.at(-1)?.bold) body.pop();
        return { entry, located: starts[i]!.located, paragraphs: paragraphs(body, gazettePage) };
    });

    return { index: parsed.entries, texts, pages: { index: indexPages, content: contentPages.map((page) => page.number) }, warnings };
}
