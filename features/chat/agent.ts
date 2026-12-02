import { API } from "../../services/api";

// The engine stand-in, mocked on purpose and on the record. What is real in it: the search runs
// against the corpus itself — the api's index lines (entries), both editions — and what it cites
// exists exactly as the explorer links it. What is mocked: everything else. The synthesized prose
// is composed here, no model behind it; the door lets any signed-in session in, no membership
// verified. What replaces each mock, when the time comes: chat: confined and cited answers (the
// engine — bodies and acts in the retrieval, a model in the synthesis, SSE from the api) and
// identity: professional membership with api: keys and authentication (the gate). The window
// itself does not change shape when they land.

// An entry of an issue's index, as the api lists it — the corpus's front matter.
export interface Entry {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        type: string;
        title: string | null;
        date: string | null;
        printedStart: number;
    };
}

export type Outcome =
    | { kind: "lines"; entries: Entry[] }
    // The refusal carries exactly what was searched, so the professional can judge the corpus, not
    // the interface. The real engine inherits the shape; it just refuses less often.
    | { kind: "nothing"; terms: string };

// Up to three tries, longest word first, then its longest pair, then the whole question: the
// entries (index lines) match by substring of the title, so a question is not a query and the
// mock does not pretend otherwise — few words, plain matches.
function terms(question: string): string[] {
    const words = [...new Set(question
        .split(/[\s،,]+/)
        .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
        .filter((word) => word.length >= 3))]
        .sort((left, right) => right.length - left.length);
    const candidates = [words[0], (words.length >= 2 ? `${words[0]} ${words[1]}` : null)]
        .filter((term): term is string => term !== null && term !== undefined);
    const whole = question.trim();
    if (whole && whole !== candidates[0] && whole.length <= 64) candidates.push(whole);
    return [...new Set(candidates)];
}

async function matches(term: string): Promise<Entry[]> {
    const url = new URL("/entries", API);
    url.search = new URLSearchParams({ "filter[title]": term, "page[size]": "5" }).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.errors?.[0]?.detail ?? `Failed to search the corpus: ${response.status}`);
    return body.data;
}

// The search: honest about what it finds and about what it does not. The first term that matches
// the index lines answers; nothing matched anywhere means the refusal goes out with the terms.
export async function search(question: string): Promise<Outcome> {
    const candidates = terms(question);
    if (candidates.length === 0) return { kind: "nothing", terms: question.trim() };
    for (const term of candidates) {
        const entries = await matches(term);
        if (entries.length > 0) return { kind: "lines", entries: entries.slice(0, 3) };
    }
    return { kind: "nothing", terms: candidates.join("', '") };
}
