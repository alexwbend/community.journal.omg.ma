import express from "express";
import database from "../services/database";
import { KINDS } from "../core/services/regulators/classify";
import { Prisma } from "../services/database/client/client";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, paging, send, sorting } from "./jsonapi";

// The regulator documents core's sources acquired (BAM, AMMC, and the portals scoped beside them),
// as JSON:API 1.1 (https://jsonapi.org/format/), described by /openapi.yaml. Read-only: core owns
// the corpus and is its only writer. The organizations' own reading of a document (triage, notes,
// watchlists) is resources/organizations.ts; this surface stays public, like /issues.
//
// A document's JSON:API id is "{portal}/{id}" (the file's URL path within its portal), and its
// self link URL-encodes both segments: the id carries slashes.
const router = express.Router();

const SORTS = ["date", "title", "portal", "seen"] as const;
const PORTAL = /^[a-z0-9.-]+$/;

// The document filters shared with resources/organizations.ts (the inbox reads the same corpus).
// `also` names filters another surface parses itself (the inbox's state), so they are accepted
// here and left out of the corpus condition.
export function documentsWhere(query: express.Request["query"], also: readonly string[] = []): Prisma.RegulatorDocumentWhereInput {
    const filter = group(query, "filter", ["portal", "section", "q", "kind", "changed", "from", "to", ...also]);
    const condition: Prisma.RegulatorDocumentWhereInput = {};
    if (filter.portal !== undefined) {
        const portals = filter.portal.split(",").map((value) => value.trim());
        for (const portal of portals) {
            if (!PORTAL.test(portal)) throw badParameter("filter[portal]", `Invalid portal "${portal}".`);
        }
        condition.portal = { in: portals };
    }
    if (filter.section !== undefined) condition.section = { in: filter.section.split(",").map((value) => value.trim()) };
    if (filter.kind !== undefined) {
        const kinds = filter.kind.split(",").map((value) => value.trim());
        for (const kind of kinds) {
            if (!(KINDS as readonly string[]).includes(kind)) throw badParameter("filter[kind]", `Invalid kind "${kind}"; expected ${KINDS.join(", ")}.`);
        }
        condition.kind = { in: kinds };
    }
    if (filter.q !== undefined) {
        if (!filter.q.trim()) throw badParameter("filter[q]", "filter[q] is a word or phrase to look for in the title or the text.");
        condition.OR = [
            { title: { contains: filter.q.trim(), mode: "insensitive" } },
            { text: { contains: filter.q.trim(), mode: "insensitive" } },
        ];
    }
    if (filter.changed !== undefined) {
        if (filter.changed !== "true" && filter.changed !== "false") throw badParameter("filter[changed]", 'filter[changed] takes "true" or "false".');
        condition.changedAt = filter.changed === "true" ? { not: null } : null;
    }
    if (filter.from !== undefined || filter.to !== undefined) {
        const date: Prisma.DateTimeNullableFilter = {};
        if (filter.from !== undefined) {
            const from = new Date(filter.from);
            if (Number.isNaN(from.getTime())) throw badParameter("filter[from]", "filter[from] is a date (YYYY-MM-DD).");
            date.gte = from;
        }
        if (filter.to !== undefined) {
            const to = new Date(filter.to);
            if (Number.isNaN(to.getTime())) throw badParameter("filter[to]", "filter[to] is a date (YYYY-MM-DD).");
            date.lte = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
        }
        condition.date = date;
    }
    return condition;
}

type Row = Awaited<ReturnType<typeof database.regulatorDocument.findFirstOrThrow>>;
// A listing omits the text layer; a detail carries it.
type ResourceRow = Omit<Row, "text"> & { text?: string | null };

function path(row: Pick<Row, "portal" | "id">) {
    return `/regulators/${encodeURIComponent(row.portal)}/${encodeURIComponent(row.id)}`;
}

// `withText` only on one document's detail: the text layer can be megabytes, and a listing
// never carries it. `hasText` says whether there is one without moving it.
function resource(row: ResourceRow, withText = false) {
    return {
        type: "regulator-documents",
        id: `${row.portal}/${row.id}`,
        attributes: {
            portal: row.portal,
            documentId: row.id,
            title: row.title,
            section: row.section,
            date: row.date,
            url: row.url,
            kind: row.kind,
            hasText: (row.textChars ?? 0) > 0,
            changed: row.change !== null,
            change: row.change ?? null,
            changedAt: row.changedAt,
            seenAt: row.seenAt,
            ...(withText ? { text: row.text } : {}),
        },
        links: { self: path(row) },
    };
}

// GET /regulators: the documents, newest first unless asked otherwise.
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        const orderBy = sorting(request.query, SORTS, "-date").map(
            ([field, direction]) =>
                (field === "seen" ? { seenAt: direction } : { [field]: direction }) as Prisma.RegulatorDocumentOrderByWithRelationInput,
        );

        const condition = documentsWhere(request.query);
        const [rows, total] = await Promise.all([
            database.regulatorDocument.findMany({ where: condition, orderBy, skip: (number - 1) * size, take: size, omit: { text: true } }),
            database.regulatorDocument.count({ where: condition }),
        ]);

        send(response, {
            ...paging("/regulators", request.query, number, size, total),
            data: rows.map((row) => resource(row)),
        });
    }),
);

// GET /regulators/{portal}/{id}: one document; `id` is the document's URL path within the portal,
// URL-encoded (its slashes included).
router.get(
    "/:portal/:id",
    handler(async (request, response) => {
        const row = await database.regulatorDocument.findUnique({ where: { portal_id: { portal: request.params.portal as string, id: request.params.id as string } } });
        if (!row) throw new ApiError(404, "Not found", `No regulator document ${request.params.portal}/${request.params.id}.`);
        send(response, { data: resource(row, true), links: { self: path(row) } });
    }),
);

export default router;
