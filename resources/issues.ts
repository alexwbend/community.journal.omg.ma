import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { exists, url } from "../services/storage";
// The editions and the R2 layout of their PDFs are defined by core, which acquires and archives the issues.
import { key, isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions";
import { MEDIA_TYPE, transform } from "../services/akomantoso";
import render from "../services/akomantoso/render";

// The issues of the Bulletin officiel as JSON:API 1.1 (https://jsonapi.org/format/), described by /openapi.yaml.
const router = express.Router();

const JSONAPI_MEDIA_TYPE = "application/vnd.api+json";
const SOURCE = "https://www.sgg.gov.ma";
const STATUSES = ["listed", "changed", "unlisted"] as const;
type Status = (typeof STATUSES)[number];
const SORTS = ["date", "number"] as const;
// What core's pipeline recorded about an issue: its text layer (inspection) and its index (table of contents).
const LAYERS = ["text", "scan", "mixed"] as const;
const INDEXES = ["pending", "ok", "none", "review", "error"] as const;
const DEFAULT_SIZE = 20;
const MAX_SIZE = 100;

class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly title: string,
        detail: string,
        readonly source?: { parameter: string },
    ) {
        super(detail);
    }
}

const badParameter = (parameter: string, detail: string) =>
    new ApiError(400, "Invalid query parameter", detail, { parameter });

type Row = NonNullable<Awaited<ReturnType<typeof find>>>;

// Every issue is read with the number of entries in its index.
const include = { _count: { select: { Entries: true } } } as const;

function find(language: Language, number: string) {
    return database.issue.findUnique({ where: { language_number: { language, number } }, include });
}

// How many entries of each issue carry a verification flag, by resource id.
async function flagged(rows: Row[]): Promise<Record<string, number>> {
    const indexed = rows.filter((row) => row._count.Entries > 0);
    if (indexed.length === 0) return {};
    const groups = await database.entry.groupBy({
        by: ["language", "number"],
        where: { OR: indexed.map((row) => ({ language: row.language, number: row.number })), flags: { isEmpty: false } },
        _count: { _all: true },
    });
    return Object.fromEntries(groups.map((group) => [`${group.language}/${group.number}`, group._count._all]));
}

// An issue is "changed" when sgg.gov.ma changed its listing entry, "unlisted" when the latest listing of its
// edition no longer includes it (seenAt is stamped on every listing pass), "listed" otherwise.
async function latest(languages: readonly Language[]): Promise<Record<string, Date | null>> {
    const groups = await database.issue.groupBy({
        by: ["language"],
        where: { language: { in: [...languages] } },
        _max: { seenAt: true },
    });
    return Object.fromEntries(groups.map((group) => [group.language, group._max.seenAt]));
}

function status(row: Row, newest: Record<string, Date | null>): Status {
    if (row.change !== null) return "changed";
    const max = newest[row.language];
    return max && row.seenAt < max ? "unlisted" : "listed";
}

function path(language: string, number: string) {
    return `/issues/${encodeURIComponent(language)}/${encodeURIComponent(number)}`;
}

function resource(row: Row, newest: Record<string, Date | null>, flags: Record<string, number>, archived?: boolean) {
    const language = row.language as Language;
    const id = `${row.language}/${row.number}`;
    return {
        type: "issues",
        id,
        attributes: {
            language: row.language,
            number: row.number,
            date: row.date,
            sourceId: row.sourceId,
            seenAt: row.seenAt,
            status: status(row, newest),
            change: row.change,
            changedAt: row.changedAt,
            pages: row.pages,
            layer: row.layer,
            index: row.indexState,
            indexSource: row.indexSource,
            entries: row._count.Entries,
            flaggedEntries: flags[id] ?? 0,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        links: {
            self: path(row.language, row.number),
            source: new URL(row.url, SOURCE).toString(),
            archive: url(key(language, row.number)),
        },
        ...(archived === undefined ? {} : { meta: { archived } }),
    };
}

function send(response: express.Response, document: object, status = 200) {
    response.status(status).type(JSONAPI_MEDIA_TYPE).send(JSON.stringify({ jsonapi: { version: "1.1" }, ...document }));
}

function fail(response: express.Response, error: unknown) {
    const known = error instanceof ApiError;
    if (!known) console.error(error);
    send(
        response,
        {
            errors: [
                {
                    status: String(known ? error.status : 500),
                    title: known ? error.title : "Internal server error",
                    detail: known ? error.message : "The request could not be processed.",
                    ...(known && error.source ? { source: error.source } : {}),
                },
            ],
        },
        known ? error.status : 500,
    );
}

function handler(
    action: (request: express.Request, response: express.Response) => Promise<void>,
): express.RequestHandler {
    return (request, response) => {
        action(request, response).catch((error) => fail(response, error));
    };
}

// `request.query` is parsed by the "extended" query parser (index.ts): filter[x]=y is { filter: { x: "y" } }.
function group(query: express.Request["query"], name: string, allowed: readonly string[]): Record<string, string> {
    const value = query[name];
    if (value === undefined) return {};
    if (typeof value !== "object" || Array.isArray(value)) throw badParameter(name, `${name} takes members: ${name}[member]=value.`);
    const result: Record<string, string> = {};
    for (const [member, entry] of Object.entries(value as Record<string, unknown>)) {
        if (!allowed.includes(member)) throw badParameter(`${name}[${member}]`, `Unknown ${name} member "${member}"; expected one of: ${allowed.join(", ")}.`);
        if (typeof entry !== "string") throw badParameter(`${name}[${member}]`, `${name}[${member}] takes a single value.`);
        result[member] = entry;
    }
    return result;
}

function list<T extends string>(parameter: string, value: string, allowed: readonly T[]): T[] {
    const values = value.split(",").map((entry) => entry.trim());
    for (const entry of values) {
        if (!(allowed as readonly string[]).includes(entry)) {
            throw badParameter(parameter, `Invalid value "${entry}"; expected one of: ${allowed.join(", ")}.`);
        }
    }
    return [...new Set(values)] as T[];
}

function integer(parameter: string, value: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
    if (value === undefined) return fallback;
    const number = Number(value);
    if (!/^\d+$/.test(value) || number < 1 || number > max) {
        throw badParameter(parameter, `${parameter} must be an integer from 1 to ${max === Number.MAX_SAFE_INTEGER ? "the last page" : max}.`);
    }
    return number;
}

// The query string of a collection link, keeping the other parameters as the client sent them.
function link(query: express.Request["query"], number: number): string {
    const pairs: string[] = [];
    for (const [name, value] of Object.entries(query)) {
        if (name === "page") continue;
        if (typeof value === "string") pairs.push(`${name}=${encodeURIComponent(value).replace(/%2C/g, ",")}`);
        else if (value && typeof value === "object") {
            for (const [member, entry] of Object.entries(value as Record<string, unknown>)) {
                pairs.push(`${name}[${member}]=${encodeURIComponent(String(entry)).replace(/%2C/g, ",")}`);
            }
        }
    }
    const size = (query.page as Record<string, string> | undefined)?.size;
    if (size !== undefined) pairs.push(`page[size]=${encodeURIComponent(size)}`);
    pairs.push(`page[number]=${number}`);
    return `/issues?${pairs.join("&")}`;
}

// GET /issues
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["language", "number", "status", "layer", "index"]);
        const paging = group(request.query, "page", ["number", "size"]);
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES;
        const statuses = filter.status ? list("filter[status]", filter.status, STATUSES) : [];
        const layers = filter.layer ? list("filter[layer]", filter.layer, LAYERS) : [];
        const indexes = filter.index ? list("filter[index]", filter.index, INDEXES) : [];
        const number = integer("page[number]", paging.number, 1);
        const size = integer("page[size]", paging.size, DEFAULT_SIZE, MAX_SIZE);

        const sorts = (typeof request.query.sort === "string" ? request.query.sort : "-date,-number").split(",");
        if (request.query.sort !== undefined && typeof request.query.sort !== "string") throw badParameter("sort", "sort takes a single comma-separated value.");
        const orderBy = sorts.map((entry) => {
            const field = entry.startsWith("-") ? entry.slice(1) : entry;
            if (!(SORTS as readonly string[]).includes(field)) {
                throw badParameter("sort", `Unknown sort field "${field}"; expected ${SORTS.join(", ")}, optionally prefixed by "-".`);
            }
            return { [field]: entry.startsWith("-") ? "desc" : "asc" } as { date: "asc" | "desc" } | { number: "asc" | "desc" };
        });

        const newest = await latest(LANGUAGES);

        const where: Prisma.IssueWhereInput = { language: { in: languages } };
        if (filter.number) where.number = { contains: filter.number };
        if (layers.length > 0) where.layer = { in: layers };
        if (indexes.length > 0) where.indexState = { in: indexes };
        if (statuses.length > 0 && statuses.length < STATUSES.length) {
            const unchanged = { change: { equals: Prisma.DbNull } };
            where.OR = statuses.flatMap((wanted): Prisma.IssueWhereInput[] => {
                if (wanted === "changed") return [{ change: { not: Prisma.DbNull } }];
                return languages.flatMap((language) => {
                    const max = newest[language];
                    if (!max) return [];
                    return [{ language, ...unchanged, seenAt: wanted === "unlisted" ? { lt: max } : { gte: max } }];
                });
            });
            // No clause can match (e.g. unlisted on an empty edition): an empty OR matches nothing.
        }

        const [rows, total] = await Promise.all([
            database.issue.findMany({ where, orderBy, skip: (number - 1) * size, take: size, include }),
            database.issue.count({ where }),
        ]);

        const flags = await flagged(rows);
        const last = Math.max(1, Math.ceil(total / size));
        send(response, {
            meta: { total },
            links: {
                self: link(request.query, number),
                first: link(request.query, 1),
                prev: number > 1 ? link(request.query, Math.min(number - 1, last)) : null,
                next: number < last ? link(request.query, number + 1) : null,
                last: link(request.query, last),
            },
            data: rows.map((row) => resource(row, newest, flags)),
        });
    }),
);

function edition(language: string): Language {
    if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
    return language;
}

async function issue(request: express.Request): Promise<Row> {
    const language = edition(request.params.language as string);
    const number = request.params.number as string;
    const row = await find(language, number);
    if (!row) throw new ApiError(404, "Not found", `No issue ${number} in the ${language} edition.`);
    return row;
}

// GET /issues/:language/:number
router.get(
    "/:language/:number",
    handler(async (request, response) => {
        const row = await issue(request);
        const language = row.language as Language;
        const [newest, archived, flags] = await Promise.all([latest([language]), exists(key(language, row.number)), flagged([row])]);
        send(response, { data: resource(row, newest, flags, archived), links: { self: path(row.language, row.number) } });
    }),
);

// The issue in Akoma Ntoso, transformed on request from its archived PDF.
// `/akn` returns { report, xml, html } for the UI; `/akn.xml` the document itself (application/akn+xml);
// `/akn.html` its HTML rendering, for <la-akoma-ntoso>. These are not JSON:API documents.
// The transform reads Arabic: the French edition is served as PDF only.
async function akn(request: express.Request) {
    const row = await issue(request);
    if (row.language !== "ar") throw new ApiError(409, "Conflict", "The Akoma Ntoso transform reads the Arabic edition only.");
    if (!(await exists(key("ar", row.number)))) throw new ApiError(409, "Conflict", "Issue not archived yet.");
    return transform({ number: row.number, date: row.date, pdf: url(key("ar", row.number)) });
}

router.get(
    "/:language/:number/akn.xml",
    handler(async (request, response) => {
        const result = await akn(request);
        response.type(MEDIA_TYPE).send(result.xml);
    }),
);

router.get(
    "/:language/:number/akn.html",
    handler(async (request, response) => {
        const result = await akn(request);
        response.type("html").send(await render(result.xml));
    }),
);

router.get(
    "/:language/:number/akn",
    handler(async (request, response) => {
        let result: Awaited<ReturnType<typeof akn>>;
        try {
            result = await akn(request);
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError(422, "Transform failed", (error as Error).message);
        }
        response.json({ ...result, html: await render(result.xml) });
    }),
);

export default router;
