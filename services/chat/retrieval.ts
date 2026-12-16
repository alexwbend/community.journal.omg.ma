import database from "../database";
import { Prisma } from "../database/client/client";
import { xmlOf } from "../lake/address";
import { articles, elementOf, pick, words } from "./articles";
import { latest, scopeMode, sourceKey } from "./scope";
import type { Hints, ScopeMode, Source } from "./scope";

// The v1 retrieval, exactly as the research workload designed it: three passage kinds — entry
// lines (both editions), extracted bodies (Arabic, states ok and review), acts (Akoma Ntoso,
// de-tagged to their words) — found by plain lexical matching, newest first, an act standing
// in for the text it vouches for. No index, no trigrams yet: the corpus is small enough for the scans, and speed work
// waits for depth that demands it (pg_trgm sits in the image for that day).
//
// The workbench's half: a question may carry the sources the professional referenced and the
// hints they gave (services/chat/scope.ts). Referenced sources are read directly - an act by its
// articles, so a passage is an article and its citation lands on it - and by default they are
// all the answer may draw from; the search runs after them only when the professional widened
// the scope, and always under their hints (edition, type of text, period, the date it stands at).

// What retrieval can hand the model: a numbered passage with its citation on its back.
export interface Passage {
    kind: "act" | "body" | "entry";
    language: string;
    issue: string;
    position: number;
    title: string | null;
    date: string | null;
    text: string;
    // One element of the act, when the passage is one: the article's eId and its number as printed.
    eId?: string;
    label?: string;
}

// The refusal carries what was searched, so the professional can judge the corpus, not the
// interface. `mode` is where the passages could come from.
export interface Found {
    passages: Passage[];
    searched: string[];
    mode: ScopeMode;
}

// What a question is asked under, as retrieval takes it.
export interface Asked {
    sources?: readonly Source[];
    hints?: Hints;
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
const PASSAGES = 8; // searched passages into the prompt
const REFERENCED = 24; // referenced passages into the prompt: articles are short, and asked for
const CARRIED = 40_000; // characters of passages the prompt carries
const ACT_CHARS = 6000;
const BODY_CHARS = 6000;
// How much of a passage is kept before the match: a long text is shown around the words that
// found it, not from its first line - else the model is handed a passage that does not hold them.
const LEAD_CHARS = 1500;

// The hints that narrow a search, as dates: the period, and the day the question stands at.
function bounds(hints: Hints): { from?: Date; to?: Date } {
    const last = latest(hints);
    return { ...(hints.from ? { from: new Date(hints.from) } : {}), ...(last ? { to: new Date(last) } : {}) };
}

async function entries(term: string, hints: Hints = {}): Promise<Passage[]> {
    const { from, to } = bounds(hints);
    const rows = await database.entry.findMany({
        where: {
            title: { contains: term, mode: "insensitive" },
            ...(hints.language ? { language: hints.language } : {}),
            ...(hints.type ? { type: hints.type } : {}),
            ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
        },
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

// The bodies hold `lines` as JSONB of { text } (or plain strings) in order; the words are read out of it into one
// run of text and matched there - never against the JSON's own syntax, and across line breaks -
// with LIKE's wildcards escaped. The passage is the window around the match, newest texts first.
// Plain SQL: Prisma cannot pattern-match inside a JSONB column's text. The hints narrow it by the
// entry's own columns; a text without a date is outside any period. The query is built apart
// from its run, so its text can be checked against a Postgres without the corpus behind it.
export function bodiesQuery(term: string, hints: Hints = {}): Prisma.Sql {
    const { from, to } = bounds(hints);
    const narrowed = Prisma.join(
        [
            Prisma.sql`TRUE`,
            ...(hints.language ? [Prisma.sql`"t"."language"::text = ${hints.language}`] : []),
            ...(hints.type ? [Prisma.sql`"e"."type" = ${hints.type}`] : []),
            ...(from ? [Prisma.sql`"e"."date" >= ${from}`] : []),
            ...(to ? [Prisma.sql`"e"."date" <= ${to}`] : []),
        ],
        " AND ",
    );
    return Prisma.sql`
        SELECT "t"."language"::text AS "language", "t"."number", "t"."position", "e"."title", "e"."date",
               substr("b"."body", greatest(1, strpos(lower("b"."body"), lower(${term})) - ${LEAD_CHARS}::int), ${BODY_CHARS}::int) AS "text"
          FROM "Text" "t" JOIN "Entry" "e" ON "e"."language" = "t"."language" AND "e"."number" = "t"."number" AND "e"."position" = "t"."position",
               LATERAL (SELECT regexp_replace(string_agg(CASE WHEN jsonb_typeof("line") = 'string' THEN "line" #>> '{}' ELSE "line"->>'text' END, ' ' ORDER BY "ord"), '\\s+', ' ', 'g') AS "body"
                          FROM jsonb_array_elements(CASE WHEN jsonb_typeof("t"."lines") = 'array' THEN "t"."lines" ELSE '[]'::jsonb END) WITH ORDINALITY AS "lines"("line", "ord")) "b"
         WHERE "t"."state" IN ('ok', 'review') AND "t"."lines" IS NOT NULL
           AND "b"."body" ILIKE ${"%" + literal(term) + "%"}
           AND ${narrowed}
         ORDER BY "e"."date" DESC NULLS LAST, "t"."language", "t"."number", "t"."position"
         LIMIT ${BODIES}::int`;
}

async function bodies(term: string, hints: Hints = {}): Promise<Passage[]> {
    const rows = await database.$queryRaw<{ language: string; number: string; position: number; title: string | null; date: Date | null; text: string }[]>(bodiesQuery(term, hints));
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

// The window of a long text around the words that found it.
export function around(text: string, term: string, size: number): string {
    const at = text.toLowerCase().indexOf(term.toLowerCase());
    const start = at === -1 ? 0 : Math.max(0, at - LEAD_CHARS);
    return text.slice(start, start + size);
}

// An act, when the passage's text has one: the corpus's highest form of citation — the
// gate-kept Akoma Ntoso document. The article that holds the words that found it, when the act
// has articles and one does - cited as that article; else its words read out of the tags,
// around the match.
async function act(passage: Passage, term: string): Promise<Passage | null> {
    const xml = await xmlOf(passage.language, passage.issue, passage.position);
    if (!xml) return null;
    const lower = term.toLowerCase();
    const holding = articles(xml).find((entry) => entry.text.toLowerCase().includes(lower));
    if (holding) return { ...passage, kind: "act", text: around(holding.text, term, ACT_CHARS), eId: holding.eId, label: holding.label };
    const text = around(words(xml), term, ACT_CHARS);
    if (!text) return null;
    return { ...passage, kind: "act", text };
}

// The corpus's own words for the sources a professional referenced: each one's title and date
// from its entry, and - when it names an element - the element's number as printed. A source
// that is not a text of the corpus, or names an element its act does not have, is `missing`:
// the caller refuses it by name, never answers around it.
export async function resolveSources(sources: readonly Source[]): Promise<{ found: Source[]; missing: Source[] }> {
    const found: Source[] = [];
    const missing: Source[] = [];
    for (const source of sources) {
        const where = { language_number_position: { language: source.language as "ar" | "fr", number: source.issue, position: source.position } };
        const entry = await database.entry.findUnique({ where, select: { title: true, date: true } });
        if (!entry) {
            missing.push(source);
            continue;
        }
        const described: Source = {
            language: source.language,
            issue: source.issue,
            position: source.position,
            title: entry.title,
            date: entry.date?.toISOString().slice(0, 10) ?? null,
        };
        if (source.eId) {
            const xml = await xmlOf(source.language, source.issue, source.position);
            const element = xml ? elementOf(xml, source.eId) : null;
            if (!element) {
                missing.push(source);
                continue;
            }
            described.eId = source.eId;
            described.label = element.label;
        }
        found.push(described);
    }
    return { found, missing };
}

// The stored lines of a text ({ text } objects, or strings) as one run of words.
function body(lines: unknown): string {
    if (!Array.isArray(lines)) return "";
    return lines
        .map((line) => (typeof line === "string" ? line : String((line as { text?: unknown })?.text ?? "")))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
}

// The passages of the sources the professional referenced, read directly: the element they
// named; else the act by its articles - all of them when they fit, the ones holding the
// question's words when they do not; else the act's words, the text's extracted body, or the
// index line, whichever the corpus holds of it. Every source yields something: what was
// referenced is never silently dropped.
async function referenced(sources: readonly Source[], question: string): Promise<Passage[]> {
    const passages: Passage[] = [];
    if (sources.length === 0) return passages;
    const budget = Math.max(4000, Math.floor(CARRIED / sources.length));
    const cap = Math.max(2, Math.floor(REFERENCED / sources.length));
    const term = terms(question)[0] ?? "";
    for (const source of sources) {
        const where = { language_number_position: { language: source.language as "ar" | "fr", number: source.issue, position: source.position } };
        const base = { language: source.language, issue: source.issue, position: source.position, title: source.title ?? null, date: source.date ?? null };
        const xml = await xmlOf(source.language, source.issue, source.position);
        if (xml) {
            if (source.eId) {
                const element = elementOf(xml, source.eId);
                if (element?.text) {
                    passages.push({ ...base, kind: "act", text: around(element.text, term, budget), eId: source.eId, label: element.label });
                    continue;
                }
            }
            const cut = pick(articles(xml), question, budget, cap);
            if (cut.length) {
                for (const entry of cut) passages.push({ ...base, kind: "act", text: around(entry.text, term, Math.min(budget, ACT_CHARS * 2)), eId: entry.eId, label: entry.label });
                continue;
            }
            const whole = around(words(xml), term, budget);
            if (whole) {
                passages.push({ ...base, kind: "act", text: whole });
                continue;
            }
        }
        const text = await database.text.findUnique({ where, select: { lines: true } });
        const read = text ? around(body(text.lines), term, budget) : "";
        if (read) {
            passages.push({ ...base, kind: "body", text: read });
            continue;
        }
        const entry = await database.entry.findUnique({ where, select: { type: true, section: true, title: true, date: true } });
        if (entry) {
            passages.push({
                ...base,
                kind: "entry",
                text: [entry.section ? `${entry.type} — ${entry.section}` : entry.type, entry.title ?? "", entry.date ? entry.date.toISOString().slice(0, 10) : ""].filter(Boolean).join(" · "),
            });
        }
    }
    return passages;
}

// The search: terms until something is found — first word, its pair, then the whole question.
// Passages deduplicate by where they sit (the acts replace the texts they vouch for) and stop
// at a size the prompt can carry. With referenced sources, those come first and - unless the
// professional widened the scope - alone; the hints narrow whatever is searched.
export async function retrieve(question: string, asked: Asked = {}): Promise<Found> {
    const sources = asked.sources ?? [];
    const hints = asked.hints ?? {};
    const mode = scopeMode(sources, hints);
    const passages = await referenced(sources, question);
    const searched: string[] = [];
    if (mode === "references") return { passages, searched, mode };

    // A text already referenced is not searched for again.
    const seen = new Set(sources.map((source) => sourceKey({ language: source.language, issue: source.issue, position: source.position })));
    const found = new Map<string, { passage: Passage; term: string }>();
    for (const term of terms(question)) {
        searched.push(term);
        const matches = [...(await Promise.all([bodies(term, hints), entries(term, hints)])).flat()];
        for (const match of matches) {
            const key = `${match.language}/${match.issue}/${match.position}`;
            if (found.has(key) || seen.has(key)) continue;
            found.set(key, { passage: match, term });
        }
        if (found.size > 0 && searched.length >= Math.min(2, terms(question).length)) break;
        if (found.size >= PASSAGES) break;
    }

    // What the terms found is ranked by how much of the question each passage carries: the
    // corpus is large and the prompt budget is small, so the closest passages go in, not
    // merely the newest ones the SQL happened to return first.
    const words = [...new Set(question.split(/[\s،,]+/).map((word) => word.replace(/[^\p{L}\p{N}]/gu, "")).filter((word) => word.length >= 3))];
    const coverage = (text: string) => words.filter((word) => text.includes(word)).length;
    const ranked = [...found.entries()].sort(([, one], [, other]) => coverage(other.passage.text) - coverage(one.passage.text));

    let carried = passages.reduce((sum, passage) => sum + passage.text.length + (passage.title?.length ?? 0), 0);
    let added = 0;
    for (const [key, { passage, term }] of ranked) {
        const standing = (await act(passage, term)) ?? passage;
        const size = standing.text.length + (standing.title?.length ?? 0);
        if (seen.has(key)) continue;
        if (carried + size > CARRIED) break;
        seen.add(key);
        carried += size;
        if (added >= PASSAGES) break;
        added += 1;
        passages.push(standing);
    }
    return { passages, searched, mode };
}

// The passages as the prompt presents them, numbered as the answer cites them.
export function numbered(passages: readonly Passage[]): string {
    return passages
        .map((passage, index) => {
            const head = [
                passage.kind === "act" ? "act" : passage.kind === "body" ? "text" : "index line",
                passage.date,
                ...[passage.title].filter(Boolean),
                ...[passage.label].filter(Boolean),
            ].filter((part) => part !== null && part !== "").join(" · ");
            return `[${index + 1}] (${head})\n${passage.text}`;
        })
        .join("\n\n");
}

// The citations an answer points at, from the [n] markers the model writes, with the number it
// cited so a reference card always links to the passage its marker meant: the number is the
// passage's place in what the model was shown, not in the cited subset. An answer that cites
// nothing has no references - the passages it was shown and did not use are not its sources.
export function citedNumbers(answer: string, passages: readonly Passage[]): { n: number; passage: Passage }[] {
    const markers = new Set((answer.match(/\[(\d+)\]/g) ?? []).map((marker) => Number(marker.slice(1, -1))));
    return passages.map((passage, index) => ({ n: index + 1, passage })).filter(({ n }) => markers.has(n));
}

// The system's word to the model: confined, cited, honest. The passage list follows it.
export const CONFINEMENT = `You are the answering half of journal.omg.ma, a corpus of Morocco's Bulletin officiel: every official text since 1912, in Arabic and French. Answer ONLY from the numbered passages given beneath the question, in the language the question asks in. Cite a passage's number in square brackets, like [2], for whatever you take from it — a number, a date, a name, a title. If the passages do not hold the answer, say plainly that the corpus does not hold it; never guess, never complete from your own knowledge, never state what no passage shows. Keep the answer short — a few sentences — unless the question asks for more.`;

// What the confinement adds when the passages are the professional's references and nothing else
// was searched: the honest "not here" is about those sources, not about the corpus.
export function confinedTo(mode: ScopeMode): string {
    return mode === "references"
        ? " The passages are the sources the professional referenced, and nothing else was searched: if they do not hold the answer, say that the referenced sources do not hold it - never that the corpus does not."
        : "";
}

// The professional's note, as the prompt carries it: how to read the question, in their words.
// It is guidance, never a source - the model may not cite it or take a fact from it.
export function noted(hints: Hints): string {
    return hints.note ? `\n\nThe professional's note on how to read the question (their guidance; not a passage, never cite it, take no fact from it): ${hints.note}` : "";
}

// The refusal a question finds when the corpus holds nothing: deterministic, no model behind
// it, and in the question's own script.
export function refusal(question: string, searched: string[]): string {
    const words = searched.join("', '");
    const arabic = /[\u0600-\u06FF]/.test(question);
    return arabic
        ? `لا شيء في المدونة يطابق ما سُئل عنه؛ بحثتُ في «${words}» — في مداخل فهرس النسختين وفي متون النصوص. هذه حدود الرواق اليوم: الجريدة الرسمية بالعربية عميقة المغرفة، أما الفرنسية فلم تُستخرج متونها بعد.`
        : `Rien dans le corpus ne correspond à ce qui est demandé ; la recherche a porté sur « ${words} » — dans les lignes du sommaire des deux éditions et dans les corps extraits. Voici la limite d'aujourd'hui : l'édition arabe est profonde, l'édition française n'a pas encore ses corps extraits.`;
}
