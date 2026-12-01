import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The editions, and the rules entries are verified against, are defined by core, which reads the indexes.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions";
// The codes come from core's rules table: what an entry can be flagged with.
import { codes } from "../core/services/flags/rules";
// Open flags as the entries and texts rows carry them, worst first.
import { openFlags } from "./flags";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The entries of the issues' indexes as JSON:API 1.1, described by /openapi.yaml. An entry is one text listed
// in an issue's table of contents: what the text is, and the printed pages it runs over.
const router = express.Router();

// `issue` orders by the issue (its date, then its number); `date` is the text's own date.
const SORTS = ["issue", "position", "date"] as const;

type Row = NonNullable<Awaited<ReturnType<typeof find>>>;

// Every entry is read with the state of its text, when core has one for it, and with the flags
// a stage raised on it that still stand (open: core/services/flags). Resolved and dismissed
// ones live on in the Flag model, listed at /flags; backoffice rows carry what a person reviews.
const include = {
    Text: { select: { state: true } },
    Flags: { where: { state: "open" }, select: { code: true, severity: true, detail: true } },
} as const;

function find(language: Language, number: string, position: number) {
    return database.entry.findUnique({ where: { language_number_position: { language, number, position } }, include });
}

function issuePath(language: string, number: string) {
    return `/issues/${encodeURIComponent(language)}/${encodeURIComponent(number)}`;
}

function path(row: Row) {
    return `/entries/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`;
}

function resource(row: Row) {
    const id = `${row.language}/${row.number}/${row.position}`;
    return {
        type: "entries",
        id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            section: row.section,
            type: row.type,
            issuer: row.issuer,
            textNumber: row.textNumber,
            date: row.date ? row.date.toISOString().slice(0, 10) : null,
            hijriDate: row.hijriDate,
            title: row.title,
            printedStart: row.printedStart,
            printedEnd: row.printedEnd,
            pageNote: row.pageNote,
            raw: row.raw,
            source: row.source,
            flags: openFlags(row.Flags),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        relationships: {
            issue: {
                data: { type: "issues", id: `${row.language}/${row.number}` },
                links: { related: issuePath(row.language, row.number) },
            },
            // The text the entry announces: null until core has located or extracted it.
            text: row.Text
                ? { data: { type: "texts", id }, links: { related: `/texts/${path(row).slice("/entries/".length)}` }, meta: { state: row.Text.state } }
                : { data: null },
        },
        links: { self: path(row) },
    };
}

// GET /entries
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["language", "issue", "type", "flag", "flagged", "title", "textNumber", "source"]);
        const page = group(request.query, "page", ["number", "size"]);
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES;
        const FLAG_CODES = codes("entry");
        const flags = filter.flag ? list("filter[flag]", filter.flag, FLAG_CODES) : [];
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        if (filter.flagged !== undefined && !["true", "false"].includes(filter.flagged)) {
            throw badParameter("filter[flagged]", "filter[flagged] is true or false.");
        }

        const where: Prisma.EntryWhereInput = { language: { in: languages } };
        if (filter.issue) where.number = filter.issue;
        // Types are matched as given: the vocabulary is core's, and a few entries carry a type outside it.
        if (filter.type !== undefined) where.type = { in: filter.type.split(",").map((type) => type.trim()) };
        if (filter.source) where.source = filter.source;
        if (filter.title) where.title = { contains: filter.title, mode: "insensitive" };
        if (filter.textNumber) where.textNumber = { contains: filter.textNumber };
        // Flagging is about open flags: resolved and dismissed ones are reviewed history (/flags).
        if (flags.length > 0) where.Flags = { some: { state: "open", code: { in: flags } } };
        else if (filter.flagged !== undefined) where.Flags = filter.flagged === "true" ? { some: { state: "open" } } : { none: { state: "open" } };

        const orderBy = sorting(request.query, SORTS, "-issue,position").flatMap(
            ([field, direction]): Prisma.EntryOrderByWithRelationInput[] => {
                if (field === "issue") return [{ Issue: { date: direction } }, { number: direction }];
                if (field === "date") return [{ date: { sort: direction, nulls: "last" } }];
                return [{ position: direction }];
            },
        );

        const [rows, total] = await Promise.all([
            database.entry.findMany({ where, orderBy, skip: (number - 1) * size, take: size, include }),
            database.entry.count({ where }),
        ]);

        send(response, { ...paging("/entries", request.query, number, size, total), data: rows.map(resource) });
    }),
);

// GET /entries/:language/:number/:position
router.get(
    "/:language/:number/:position",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>;
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
        const row = /^\d+$/.test(position!) ? await find(language, number!, Number(position)) : null;
        if (!row) throw new ApiError(404, "Not found", `No entry ${position} in issue ${number} of the ${language} edition.`);
        send(response, { data: resource(row), links: { self: path(row) } });
    }),
);

export default router;
