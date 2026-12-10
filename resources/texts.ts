import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The editions are defined by core, which acquires the issues and extracts their texts.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions";
// The codes are core's rules table: what a text can be flagged with.
import { codes } from "../core/services/flags/rules";
// Open flags as the entries and texts rows carry them, worst first.
import { openFlags } from "./flags";
// The lake's address for an act: registry expression, manifestation, R2 object.
import { xmlOf } from "../services/lake/address";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The texts the issues publish, as JSON:API 1.1, described by /openapi.yaml. A text is the body of what an
// entry of an issue's index announces, and shares the entry's id. Collections carry what describes a text;
// its lines come with the single resource, or as plain text at `/body.txt`.
const router = express.Router();

const STATES = ["pending", "ok", "review", "needs-vision", "error"] as const;
// `issue` orders by the issue (its date, then its number); `chars` by the length of the body.
const SORTS = ["issue", "position", "chars"] as const;

// What the entry says of the text (its line of the issue's index), repeated on the text so that a
// list of texts reads on its own, and with the text's own open flags: a text is a key's other face,
// so its Flag rows ride on the entry (core/services/flags).
const entry = {
    select: {
        type: true,
        textNumber: true,
        date: true,
        title: true,
        Flags: { where: { subject: "text", state: "open" }, select: { code: true, severity: true, detail: true } },
    },
} as const;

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
    state: true,
    source: true,
    vision: true,
    createdAt: true,
    updatedAt: true,
    Entry: entry,
    Manifestation: { select: { valid: true, fidelity: true, precision: true, source: true } }, // its act: the gate's meta; the XML stays off the lists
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
            // The text's own open flags (/flags lists them with state and history); a free note is
            // the rule "other" with the note in detail.
            checks: openFlags(row.Entry.Flags),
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
            // The text's converted act", collected as XML at `…/akn` (the way `…/body.txt` is plain text):
            // its relationship meta carries the mechanical gate that judged it — validity against the OASIS
            // schema, fidelity to the source text both ways — and who converted it.
            ...(row.Manifestation && {
                // A first-class resource (/akns): the act for this text, with the gate's meta (its
                // validity against the OASIS schema, fidelity both ways, who converted it) and, as
                // the relationship's related link, its own resource — the document itself at
                // `…/akn` here and at `/akns/…/xml` there.
                akn: {
                    data: { type: "akns", id },
                    meta: {
                        valid: row.Manifestation.valid,
                        fidelity: row.Manifestation.fidelity === null ? null : Number(row.Manifestation.fidelity),
                        precision: row.Manifestation.precision === null ? null : Number(row.Manifestation.precision),
                        source: row.Manifestation.source,
                    },
                    links: { related: `/akns/${suffix(row)}` },
                },
            }),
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
        // Checks are the codes of the text's open flags, core's rules table; matches find the codes as
        // they are listed. Resolved and dismissed ones are reviewed history (/flags).
        const checks = filter.check ? list("filter[check]", filter.check, codes("text")) : [];
        const vision = boolean("filter[vision]", filter.vision);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where: Prisma.TextWhereInput = { language: { in: languages } };
        if (filter.issue) where.number = filter.issue;
        if (states.length > 0) where.state = { in: states };
        if (filter.source) where.source = filter.source;
        if (vision !== undefined) where.vision = vision;
        const about: Prisma.EntryWhereInput = {};
        if (filter.type !== undefined) about.type = { in: filter.type.split(",").map((type) => type.trim()) };
        if (filter.title) about.title = { contains: filter.title, mode: "insensitive" };
        if (filter.textNumber) about.textNumber = { contains: filter.textNumber };
        if (checks.length > 0) about.Flags = { some: { subject: "text", state: "open", code: { in: checks } } };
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

// GET /texts/:language/:number/:position/akn: the text's Akoma Ntoso 3.0 act, exactly as stored
// (invalid ones too — the resource's relationship meta says what the gate found wrong).
router.get(
    "/:language/:number/:position/akn",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>;
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
        const xml = /^\d+$/.test(position!) ? await xmlOf(language, number!, Number(position)) : null;
        if (xml === null) throw new ApiError(404, "Not found", `No act for text ${position} in issue ${number} of the ${language} edition.`);
        response.type("application/akn+xml; charset=utf-8").send(xml);
    }),
);

export default router;
