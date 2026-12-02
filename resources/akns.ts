import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The editions are defined by core, which acquires the issues and extracts their texts.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";
// The act's HTML rendering, for <la-akoma-ntoso> — the same stylesheet the issue transform serves.
import render from "../services/akomantoso/render";

// The acts the texts convert to, as JSON:API 1.1, described by /openapi.yaml. An act is an
// Akoma Ntoso 3.0 document — the text's other code face, sharing its id — stored with the
// mechanical gate's verdict: validity against the OASIS schema, fidelity to the source text both
// ways, and who converted it. Collections carry what describes an act; the document itself
// comes as `application/akn+xml` at `…/xml` (and, unchanged, at `/texts/…/akn`).
const router = express.Router();

// `issue` orders by the issue (its date, then its number); `fidelity` by the weakest gate first.
const SORTS = ["issue", "fidelity", "position"] as const;

// What the text's entry says of the act (its line of the issue's index), repeated on the act so
// that a list of acts reads on its own.
const text = {
    select: {
        Entry: { select: { type: true, textNumber: true, date: true, title: true } },
        Issue: { select: { date: true } },
    },
} as const;

const summary = {
    language: true,
    number: true,
    position: true,
    valid: true,
    schemaError: true,
    fidelity: true,
    precision: true,
    source: true,
    createdAt: true,
    updatedAt: true,
    Text: text,
} as const;

type Row = Prisma.AknDocumentGetPayload<{ select: typeof summary }>;

function suffix(row: { language: string; number: string; position: number }) {
    return `${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`;
}

function resource(row: Row) {
    const id = `${row.language}/${row.number}/${row.position}`;
    return {
        type: "akns",
        id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            valid: row.valid,
            schemaError: row.schemaError,
            fidelity: Number(row.fidelity),
            precision: Number(row.precision),
            source: row.source,
            type: row.Text.Entry.type,
            textNumber: row.Text.Entry.textNumber,
            date: row.Text.Entry.date ? row.Text.Entry.date.toISOString().slice(0, 10) : null,
            title: row.Text.Entry.title,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        relationships: {
            // The act's other faces: the text it was converted from (the source the gate scored it
            // against), its line of the issue's index, the issue that published them both, and
            // its two directions of the citation graph (/refs: what it cites, who cites it).
            text: { data: { type: "texts", id }, links: { related: `/texts/${suffix(row)}` } },
            entry: { data: { type: "entries", id }, links: { related: `/entries/${suffix(row)}` } },
            issue: {
                data: { type: "issues", id: `${row.language}/${row.number}` },
                links: { related: `/issues/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}` },
            },
            cites: { links: { related: `/refs/${suffix(row)}` } },
            citedBy: { links: { related: `/refs?filter[cited]=${encodeURIComponent(id)}` } },
        },
        links: { self: `/akns/${suffix(row)}`, xml: `/akns/${suffix(row)}/xml` },
    };
}

function boolean(parameter: string, value: string | undefined): boolean | undefined {
    if (value === undefined) return undefined;
    if (value !== "true" && value !== "false") throw badParameter(parameter, `${parameter} is true or false.`);
    return value === "true";
}

// GET /akns
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["language", "issue", "source", "valid", "type", "title", "textNumber"]);
        const page = group(request.query, "page", ["number", "size"]);
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES;
        const valid = boolean("filter[valid]", filter.valid);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where: Prisma.AknDocumentWhereInput = { language: { in: languages } };
        if (filter.issue) where.number = filter.issue;
        if (filter.source) where.source = filter.source;
        if (valid !== undefined) where.valid = valid;
        const about: Prisma.TextWhereInput = {};
        const entry: Prisma.EntryWhereInput = {};
        if (filter.type !== undefined) entry.type = { in: filter.type.split(",").map((type) => type.trim()) };
        if (filter.title) entry.title = { contains: filter.title, mode: "insensitive" };
        if (filter.textNumber) entry.textNumber = { contains: filter.textNumber };
        if (Object.keys(entry).length > 0) about.Entry = entry;
        if (Object.keys(about).length > 0) where.Text = about;

        const orderBy = sorting(request.query, SORTS, "-issue,position").flatMap(
            ([field, direction]): Prisma.AknDocumentOrderByWithRelationInput[] => {
                if (field === "issue") return [{ Text: { Issue: { date: direction } } }, { number: direction }];
                if (field === "fidelity") return [{ fidelity: direction }];
                return [{ position: direction }];
            },
        );

        const [rows, total] = await Promise.all([
            database.aknDocument.findMany({ where, orderBy, skip: (number - 1) * size, take: size, select: summary }),
            database.aknDocument.count({ where }),
        ]);

        send(response, { ...paging("/akns", request.query, number, size, total), data: rows.map((row) => resource(row)) });
    }),
);

// The act an id names, and the text, entry and issue it shares that id with.
async function find(request: express.Request) {
    const { language, number, position } = request.params as Record<string, string>;
    if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
    const row = /^\d+$/.test(position!)
        ? await database.aknDocument.findUnique({
              where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
              select: summary,
          })
        : null;
    if (!row) throw new ApiError(404, "Not found", `No act ${position} in issue ${number} of the ${language} edition.`);
    return row;
}

// GET /akns/:language/:number/:position
router.get(
    "/:language/:number/:position",
    handler(async (request, response) => {
        const document = resource(await find(request));
        send(response, { data: document, links: { self: document.links.self } });
    }),
);

// GET /akns/:language/:number/:position/akn.html: the act rendered with html.xsl, for
// <la-akoma-ntoso> (backoffice and explorer) — the same path the issue transform serves. Not a
// JSON:API document, except on error.
router.get(
    "/:language/:number/:position/akn.html",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>;
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
        const row = /^\d+$/.test(position!)
            ? await database.aknDocument.findUnique({
                  where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
                  select: { xml: true },
              })
            : null;
        if (!row) throw new ApiError(404, "Not found", `No act ${position} in issue ${number} of the ${language} edition.`);
        response.type("text/html; charset=utf-8").send(await render(row.xml, { lang: language, dir: language === "ar" ? "rtl" : "ltr" }));
    }),
);

// GET /akns/:language/:number/:position/rules: the act's LegalRuleML companion, exactly as
// stored — the interpretation half, application/legalruleml+xml. Not a JSON:API document.
router.get(
    "/:language/:number/:position/rules",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`)
        const row = /^\d+$/.test(position!)
            ? await database.ruleDocument.findUnique({
                  where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
                  select: { xml: true, valid: true, grounded: true, confined: true, obligations: true, permissions: true, prohibitions: true, rules: true, source: true },
              })
            : null
        if (!row) throw new ApiError(404, "Not found", `No rules companion for act ${position} in issue ${number} of the ${language} edition.`)
        response.type("application/legalruleml+xml; charset=utf-8").send(row.xml)
    }),
)

// GET /akns/:language/:number/:position/xml: the Akoma Ntoso 3.0 document, exactly as stored —
// the resource's attributes say what the gate found of it (the same document, unchanged, at
// `/texts/…/akn`).
router.get(
    "/:language/:number/:position/xml",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>;
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
        const row = /^\d+$/.test(position!)
            ? await database.aknDocument.findUnique({
                  where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
                  select: { xml: true },
              })
            : null;
        if (!row) throw new ApiError(404, "Not found", `No act ${position} in issue ${number} of the ${language} edition.`);
        response.type("application/akn+xml; charset=utf-8").send(row.xml);
    }),
);

export default router;
