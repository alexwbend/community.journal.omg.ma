import database from "../database";
import { Prisma } from "../database/client/client";

// The v1 retrieval, exactly as the research workload designed it: three passage kinds — entry
// lines (both editions), extracted bodies (Arabic, states ok and review), acts (Akoma Ntoso,
// de-tagged to their words) — found by plain lexical matching, ranked with the gate-kept acts
// first. No index, no trigrams yet: the corpus is small enough for the scans, and speed work
// waits for depth that demands it (pg_trgm sits in the image for that day).

// What retrieval can hand the model: a numbered passage with its citation on its back.
export interface Passage {
    kind: "act" | "body" | "entry";
    language: string;
    issue: string;
    position: number;
    title: string | null;
    date: string | null;
    text: string;
}

// The refusal carries what was searched, so the professional can judge the corpus, not the
// interface.
export interface Found {
    passages: Passage[];
    searched: string[];
}

// The words worth matching: the longest word, its longest pair, then the whole question — few
// words, plain matches, and no pretence that a question is a query.
export function terms(question: string): string[] {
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

// '%' and '_' shape LIKE patterns: a question carrying one must not widen its own search.
const literal = (term: string) => term.replace(/[\\%_]/g, (symbol) => `\\${symbol}`);

const ENTRIES = 4; // entry lines per term
const BODIES = 3; // bodies per term
const PASSAGES = 8; // passages into the prompt
const ACT_CHARS = 6000;
const BODY_CHARS = 6000;

async function entries(term: string): Promise<Passage[]> {
    const rows = await database.entry.findMany({
        where: { title: { contains: term, mode: "insensitive" } },
        orderBy: [{ date: { sort: "desc", nulls: "last" } }, { language: "asc" }],
        take: ENTRIES,
        select: { language: true, number: true, position: true, title: true, type: true, date: true, section: true },
    });
    return rows.map((row) => ({
        kind: "entry",
        language: row.language,
        issue: row.number,
        position: row.position,
        title: row.title,
        date: row.date?.toISOString().slice(0, 10) ?? null,
        text: [
            row.section ? `${row.type} — ${row.section}` : row.type,
            row.title ?? "",
            row.date ? row.date.toISOString().slice(0, 10) : "",
        ].filter(Boolean).join(" · "),
    }) as Passage);
}

// The bodies hold `lines` as JSONB of { text } in order; the words are read out of it, and
// LIKE's wildcards escaped. Plain SQL: Prisma cannot pattern-match inside a JSONB column's text.
async function bodies(term: string): Promise<Passage[]> {
    const rows = await database.$queryRaw<{ language: string; number: string; position: number; title: string | null; date: Date | null; text: string }[]>`
        SELECT "t"."language", "t"."number", "t"."position", "e"."title", "e"."date",
               left(regexp_replace((SELECT string_agg("line"->>'text', ' ' ORDER BY "ord") FROM jsonb_array_elements("t"."lines") WITH ORDINALITY AS "lines"("line", "ord")), '\s+', ' ', 'g'), ${BODY_CHARS}) AS "text"
          FROM "Text" "t" JOIN "Entry" "e" ON "e"."language" = "t"."language" AND "e"."number" = "t"."number" AND "e"."position" = "t"."position"
         WHERE "t"."state" IN ('ok', 'review') AND "t"."lines" IS NOT NULL
           AND "t"."lines"::text ILIKE ${"%" + literal(term) + "%"}
         LIMIT ${BODIES}`;
    return rows.map((row) => ({
        kind: "body",
        language: row.language,
        issue: row.number,
        position: row.position,
        title: row.title,
        date: row.date?.toISOString().slice(0, 10) ?? null,
        text: row.text,
    }) as Passage);
}

// An act, when the passage's text has one: the corpus's highest form of citation — the
// gate-kept Akoma Ntoso document, its words read out of the tags.
async function act(passage: Passage): Promise<Passage | null> {
    const row = await database.aknDocument.findUnique({
        where: { language_number_position: { language: passage.language, number: passage.issue, position: passage.position } },
        select: { xml: true },
    });
    if (!row) return null;
    const text = row.xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, ACT_CHARS);
    if (!text) return null;
    return { ...passage, kind: "act", text };
}

// The search: terms until something is found — first word, its pair, then the whole question.
// Passages deduplicate by where they sit (the acts replace the texts they vouch for) and stop
// at a size the prompt can carry.
export async function retrieve(question: string): Promise<Found> {
    const searched: string[] = [];
    const found = new Map<string, Passage>();
    for (const term of terms(question)) {
        searched.push(term);
        const matches = [...(await Promise.all([bodies(term), entries(term)])).flat()];
        for (const match of matches) {
            const key = `${match.language}/${match.issue}/${match.position}`;
            if (found.has(key)) continue;
            found.set(key, match);
        }
        if (found.size > 0 && searched.length >= Math.min(2, terms(question).length)) break;
        if (found.size >= PASSAGES) break;
    }

    const passages: Passage[] = [];
    const seen = new Set<string>();
    let carried = 0;
    for (const [key, passage] of found) {
        const standing = (await act(passage)) ?? passage;
        const size = standing.text.length + (standing.title?.length ?? 0);
        if (seen.has(key)) continue;
        if (carried + size > 40_000) break;
        seen.add(key);
        carried += size;
        if (passages.length >= PASSAGES) break;
        passages.push(standing);
    }
    return { passages, searched };
}

// The passages as the prompt presents them, numbered as the answer cites them.
export function numbered(passages: readonly Passage[]): string {
    return passages
        .map((passage, index) => {
            const head = [
                passage.kind === "act" ? "act" : passage.kind === "body" ? "text" : "index line",
                passage.date,
                ...[passage.title].filter(Boolean),
            ].filter((part) => part !== null && part !== "").join(" · ");
            return `[${index + 1}] (${head})\n${passage.text}`;
        })
        .join("\n\n");
}

// The citations an answer points at, from the [n] markers the model writes, with the number it
// cited so a reference card always links to the passage its marker meant: the number is the
// passage's place in what the model was shown, not in the cited subset. No markers, all offered:
// an honest first answer.
export function citedNumbers(answer: string, passages: readonly Passage[]): { n: number; passage: Passage }[] {
    const markers = new Set((answer.match(/\[(\d+)\]/g) ?? []).map((marker) => Number(marker.slice(1, -1))));
    const numbered = passages.map((passage, index) => ({ n: index + 1, passage }));
    const quoted = numbered.filter(({ n }) => markers.has(n));
    return quoted.length > 0 ? quoted : numbered;
}

// The citations an answer points at; the ones it never mentions are not its citations.
export function cited(answer: string, passages: readonly Passage[]): Passage[] {
    return citedNumbers(answer, passages).map(({ passage }) => toPassage(passage));
}

function toPassage(passage: Passage): Passage {
    return { ...passage, text: "" };
}

// The system's word to the model: confined, cited, honest. The passage list follows it.
export const CONFINEMENT = `You are the answering half of journal.omg.ma, a corpus of Morocco's Bulletin officiel: every official text since 1912, in Arabic and French. Answer ONLY from the numbered passages given beneath the question, in the language the question asks in. Cite a passage's number in square brackets, like [2], for whatever you take from it — a number, a date, a name, a title. If the passages do not hold the answer, say plainly that the corpus does not hold it; never guess, never complete from your own knowledge, never state what no passage shows. Keep the answer short — a few sentences — unless the question asks for more.`;

// The refusal a question finds when the corpus holds nothing: deterministic, no model behind
// it, and in the question's own script.
export function refusal(question: string, searched: string[]): string {
    const words = searched.join("', '");
    const arabic = /[\u0600-\u06FF]/.test(question);
    return arabic
        ? `لا شيء في المدونة يطابق ما سُئل عنه؛ بحثتُ في «${words}» — في مداخل فهرس النسختين وفي متون النصوص. هذه حدود الرواق اليوم: الجريدة الرسمية بالعربية عميقة المغرفة، أما الفرنسية فلم تُستخرج متونها بعد.`
        : `Rien dans le corpus ne correspond à ce qui est demandé ; la recherche a porté sur « ${words} » — dans les lignes du sommaire des deux éditions et dans les corps extraits. Voici la limite d'aujourd'hui : l'édition arabe est profonde, l'édition française n'a pas encore ses corps extraits.`;
}
