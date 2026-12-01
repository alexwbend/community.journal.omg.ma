// Stage 1, layout: positioned fragments → pages of lines in reading order.
//
// Each page is cut into bands by full-width lines (titles, headers); within a band the right column is read
// before the left one, as Arabic is. Lines are ordered right to left unless they hold no Arabic. The running
// header (page number, issue number and date) is set apart and gives the gazette page number.
import type { Fragment } from "./markleft";

export interface Line {
    text: string;
    page: number; // physical page, 1-based
    y: number; // baseline, PDF space (origin bottom left)
    left: number;
    right: number;
    column: "full" | "right" | "left";
    symbol: string; // dominant font signature (baseFont|size)
    bold: boolean;
}

export interface Page {
    number: number; // physical page, 1-based
    gazette?: number; // page number printed in the running header
    header: string;
    lines: Line[];
}

const ARABIC = /[؀-ۿ]/;
const HEADER_ZONE = 0.9; // share of the page height above which lines are running header

function isBlank(fragment: Fragment) {
    return fragment.text.trim() === "";
}

function right(fragment: Fragment) {
    return fragment.state.x + fragment.width;
}

// The gutter between two columns: the longest x-range in the middle of the page that no fragment covers,
// ignoring fragments wide enough to span both columns. Undefined on single-column pages.
function gutter(fragments: Fragment[]): number | undefined {
    const visible = fragments.filter((fragment) => !isBlank(fragment));
    if (visible.length === 0) return undefined;
    const width = Math.ceil(Math.max(...visible.map(right)));
    const occupied = new Uint32Array(width + 1);
    for (const fragment of visible) {
        if (fragment.width > width * 0.3) continue; // spans the gutter: a full-width line
        for (let x = Math.max(0, Math.floor(fragment.state.x)); x <= Math.min(width, Math.ceil(right(fragment))); x++) {
            occupied[x]++;
        }
    }
    let best: { start: number; length: number } | undefined;
    let start = -1;
    for (let x = Math.floor(width * 0.35); x <= Math.ceil(width * 0.65); x++) {
        if (occupied[x] === 0) {
            if (start < 0) start = x;
            const length = x - start + 1;
            if (!best || length > best.length) best = { start, length };
        } else {
            start = -1;
        }
    }
    return best && best.length >= 4 ? best.start + best.length / 2 : undefined;
}

// Fragments sharing a baseline, within a tolerance relative to their size.
function cluster(fragments: Fragment[]): Fragment[][] {
    const sorted = [...fragments].sort((a, b) => b.state.y - a.state.y);
    const lines: Fragment[][] = [];
    let current: Fragment[] = [];
    let y = Number.NaN;
    for (const fragment of sorted) {
        const tolerance = Math.max(2, fragment.state.fontSize * 0.4);
        if (current.length > 0 && Math.abs(fragment.state.y - y) <= tolerance) {
            current.push(fragment);
        } else {
            if (current.length > 0) lines.push(current);
            current = [fragment];
            y = fragment.state.y;
        }
    }
    if (current.length > 0) lines.push(current);
    return lines;
}

function line(fragments: Fragment[], page: number, column: Line["column"]): Line | undefined {
    const visible = fragments.filter((fragment) => !isBlank(fragment));
    if (visible.length === 0) return undefined;
    const rtl = visible.some((fragment) => ARABIC.test(fragment.text));
    const ordered = [...fragments].sort((a, b) => (rtl ? b.state.x - a.state.x : a.state.x - b.state.x));
    const text = ordered.map((fragment) => fragment.text).join("").replace(/\s+/g, " ").trim();

    // Dominant font: the one setting the most characters.
    const weights = new Map<string, number>();
    for (const fragment of visible) weights.set(fragment.symbol, (weights.get(fragment.symbol) ?? 0) + fragment.text.length);
    const symbol = [...weights.entries()].sort((a, b) => b[1] - a[1])[0]![0];

    return {
        text,
        page,
        y: Math.max(...visible.map((fragment) => fragment.state.y)),
        left: Math.min(...visible.map((fragment) => fragment.state.x)),
        right: Math.max(...visible.map(right)),
        column,
        symbol,
        bold: /bold/i.test(symbol),
    };
}

function read(fragments: Fragment[], page: number): Line[] {
    const split = gutter(fragments);
    if (split === undefined) {
        return cluster(fragments).flatMap((group) => line(group, page, "full") ?? []);
    }

    // Lines with a fragment crossing the gutter are full width; the others belong to a column.
    const lines: Line[] = [];
    for (const group of cluster(fragments)) {
        const crossing = group.some((fragment) => !isBlank(fragment) && fragment.state.x < split && right(fragment) > split);
        if (crossing) {
            const full = line(group, page, "full");
            if (full) lines.push(full);
            continue;
        }
        const rightColumn = line(group.filter((fragment) => fragment.state.x >= split), page, "right");
        const leftColumn = line(group.filter((fragment) => fragment.state.x < split), page, "left");
        if (rightColumn) lines.push(rightColumn);
        if (leftColumn) lines.push(leftColumn);
    }

    // Bands between full-width lines; within each, the right column then the left one, top to bottom.
    const ordered: Line[] = [];
    let band: Line[] = [];
    const flush = () => {
        const byY = (a: Line, b: Line) => b.y - a.y;
        ordered.push(...band.filter((l) => l.column === "right").sort(byY), ...band.filter((l) => l.column === "left").sort(byY));
        band = [];
    };
    for (const current of [...lines].sort((a, b) => b.y - a.y)) {
        if (current.column === "full") {
            flush();
            ordered.push(current);
        } else {
            band.push(current);
        }
    }
    flush();
    return ordered;
}

// Numbers set in a header. A number may be split across fragments ("5" "020"), so digit-only fragments that
// touch on the same baseline are joined, left to right as digits are written.
function numbers(header: Fragment[]): number[] {
    const digits = header.filter((fragment) => /^\d+$/.test(fragment.text.trim())).sort((a, b) => a.state.x - b.state.x);
    const runs: Fragment[][] = [];
    for (const fragment of digits) {
        const previous = runs.at(-1)?.at(-1);
        const touching =
            previous &&
            Math.abs(previous.state.y - fragment.state.y) < 2 &&
            fragment.state.x - right(previous) < Math.max(1.5, fragment.state.fontSize * 0.15);
        if (touching) runs.at(-1)!.push(fragment);
        else runs.push([fragment]);
    }
    return runs.map((run) => Number(run.map((fragment) => fragment.text.trim()).join(""))).filter((value) => value < 100000);
}

export default function layout(fragments: Fragment[], issue: { number: string }): Page[] {
    const byPage = new Map<number, Fragment[]>();
    for (const fragment of fragments) {
        const list = byPage.get(fragment.page) ?? [];
        list.push(fragment);
        byPage.set(fragment.page, list);
    }

    const pages: (Page & { candidates: number[] })[] = [];
    for (const [number, all] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
        const height = all[0]!.pageHeight;
        const isHeader = (fragment: Fragment) => number > 1 && fragment.state.y > height * HEADER_ZONE;
        const header = all.filter(isHeader);

        // Candidates for the printed page number: header fragments that are only digits, other than the issue
        // number. The header may also carry the year or the day, so the page number is settled below.
        const candidates = [...new Set(numbers(header).filter((value) => String(value) !== issue.number))];

        pages.push({
            number,
            candidates,
            header: header.map((fragment) => fragment.text).join("").replace(/\s+/g, " ").trim(),
            lines: read(all.filter((fragment) => !isHeader(fragment)), number),
        });
    }

    // Gazette pages are numbered continuously, so the page number is the candidate whose offset from the
    // physical page most pages agree on; a year or a day does not keep a constant offset.
    const votes = new Map<number, number>();
    for (const page of pages) {
        for (const offset of new Set(page.candidates.map((candidate) => candidate - page.number))) {
            votes.set(offset, (votes.get(offset) ?? 0) + 1);
        }
    }
    const [offset, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0];
    if (offset !== undefined && count >= Math.min(2, pages.length)) {
        for (const page of pages) page.gazette = page.number + offset;
    }
    for (const page of pages) delete (page as Partial<typeof page>).candidates;
    return pages;
}
