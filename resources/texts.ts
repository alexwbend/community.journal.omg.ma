import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The editions are defined by core, which acquires the issues and extracts their texts.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The texts the issues publish, as JSON:API 1.1, described by /openapi.yaml. A text is the body of what an
// entry of an issue's index announces, and shares the entry's id. Collections carry what describes a text;
// its lines come with the single resource, or as plain text at `/body.txt`.
const router = express.Router();

const STATES = ["pending", "ok", "review", "needs-vision", "error"] as const;
// `issue` orders by the issue (its date, then its number); `chars` by the length of the body.
const SORTS = ["issue", "position", "chars"] as const;

// What the entry says of the text, repeated on the text so that a list of texts reads on its own.
const entry = { select: { type: true, textNumber: true, date: true, title: true } } as const;

// The columns of a text besides its lines.
const summary = {
    language: true,
    number: true,
    position: true,
    pdfStart: true,
    pdfEnd: true,
    located: true,
    chars: true,
    lineCount: true,
    articles: true,
    imagePages: true,
    opening: true,
    closing: true,
    checks: true,
    state: true,
    source: true,
    vision: true,
    createdAt: true,
    updatedAt: true,
    Entry: entry,
} as const;

type Row = Prisma.TextGetPayload<{ select: typeof summary }>;

function issuePath(row: Row) {
    return `/issues/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}`;
}

function suffix(row: Row) {
    return `${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`;
}

// The lines as stored are objects ({ text, ... }, as the page reader returns them): the api serves their text.
function texts(lines: unknown): string[] {
    if (!Array.isArray(lines)) return [];
    return lines.map((line) => (typeof line === "string" ? line : String((line as { text?: unknown })?.text ?? "")));
}

function resource(row: Row, lines?: string[]) {
    const id = `${row.language}/${row.number}/${row.position}`;
    return {
        type: "texts",
        id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            type: row.Entry.type,
            textNumber: row.Entry.textNumber,
            date: row.Entry.date ? row.Entry.date.toISOString().slice(0, 10) : null,
            title: row.Entry.title,
            pdfStart: row.pdfStart,
            pdfEnd: row.pdfEnd,
            located: row.located,
            chars: row.chars,
            lineCount: row.lineCount,
            articles: row.articles,
            imagePages: row.imagePages,
            opening: row.opening,
            closing: row.closing,
            checks: row.checks,
            state: row.state,
            source: row.source,
            vision: row.vision,
            ...(lines === undefined ? {} : { lines }),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        relationships: {
            entry: { data: { type: "entries", id }, links: { related: `/entries/${suffix(row)}` } },
            issue: { data: { type: "issues", id: `${row.language}/${row.number}` }, links: { related: issuePath(row) } },
        },
        links: { self: `/texts/${suffix(row)}`, body: `/texts/${suffix(row)}/body.txt` },
    };
}

function boolean(parameter: string, value: string | undefined): boolean | undefined {
    if (value === undefined) return undefined;
    if (value !== "true" && value !== "false") throw badParameter(parameter, `${parameter} is true or false.`);
    return value === "true";
}

// GET /texts
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["language", "issue", "state", "check", "source", "vision", "type", "title", "textNumber"]);
        const page = group(request.query, "page", ["number", "size"]);
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES;
        const states = filter.state ? list("filter[state]", filter.state, STATES) : [];
        const vision = boolean("filter[vision]", filter.vision);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where: Prisma.TextWhereInput = { language: { in: languages } };
        if (filter.issue) where.number = filter.issue;
        if (states.length > 0) where.state = { in: states };
        // Checks are matched as given: their codes are core's, and a few are free notes ("other:...").
        if (filter.check !== undefined) where.checks = { hasSome: filter.check.split(",").map((check) => check.trim()) };
        if (filter.source) where.source = filter.source;
        if (vision !== undefined) where.vision = vision;
        const about: Prisma.EntryWhereInput = {};
        if (filter.type !== undefined) about.type = { in: filter.type.split(",").map((type) => type.trim()) };
        if (filter.title) about.title = { contains: filter.title, mode: "insensitive" };
        if (filter.textNumber) about.textNumber = { contains: filter.textNumber };
        if (Object.keys(about).length > 0) where.Entry = about;

        const orderBy = sorting(request.query, SORTS, "-issue,position").flatMap(
            ([field, direction]): Prisma.TextOrderByWithRelationInput[] => {
                if (field === "issue") return [{ Issue: { date: direction } }, { number: direction }];
                if (field === "chars") return [{ chars: { sort: direction, nulls: "last" } }];
                return [{ position: direction }];
            },
        );

        const [rows, total] = await Promise.all([
            database.text.findMany({ where, orderBy, skip: (number - 1) * size, take: size, select: summary }),
            database.text.count({ where }),
        ]);

        send(response, { ...paging("/texts", request.query, number, size, total), data: rows.map((row) => resource(row)) });
    }),
);

// The text an id names, with its lines.
async function find(request: express.Request) {
    const { language, number, position } = request.params as Record<string, string>;
    if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
    const row = /^\d+$/.test(position!)
        ? await database.text.findUnique({
              where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
              select: { ...summary, lines: true },
          })
        : null;
    if (!row) throw new ApiError(404, "Not found", `No text ${position} in issue ${number} of the ${language} edition.`);
    return row;
}

// GET /texts/:language/:number/:position
router.get(
    "/:language/:number/:position",
    handler(async (request, response) => {
        const { lines, ...row } = await find(request);
        const document = resource(row, texts(lines));
        send(response, { data: document, links: { self: document.links.self } });
    }),
);

// GET /texts/:language/:number/:position/body.txt: the text as plain text, one printed line per line.
router.get(
    "/:language/:number/:position/body.txt",
    handler(async (request, response) => {
        const row = await find(request);
        response.type("text/plain; charset=utf-8").send(texts(row.lines).join("\n"));
    }),
);

export default router;
