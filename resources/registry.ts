import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The vocabulary and the registry's kinds are core's (core/services/akn, core/services/registry).
import { ACTORS, NAMES, TYPES } from "../core/services/akn/vocabulary";
import { KINDS } from "../core/services/registry";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The registry, as JSON:API 1.1, described by /openapi.yaml: one resource per document the corpus
// acquired, whatever its source — typed the way Akoma Ntoso types a document (type, its declared
// name, the actor whose numbering the number is), with its Work and Expression IRIs once they are
// minted, and its provenance. Core's registry collector writes it (core/enrichers/registry.ts);
// the api only reads. `/registry/counts` is the corpus at a glance, for the site and the
// backoffice.
const router = express.Router();

const STATUSES = ["identified", "identity-pending", "type-unknown"] as const;
const SORTS = ["date", "version", "kind", "key", "updated"] as const;

type Row = Prisma.SourceDocumentGetPayload<object>;

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

function self(row: { kind: string; key: string }) {
    return `/registry/${row.kind}/${row.key.split("/").map(encodeURIComponent).join("/")}`;
}

function resource(row: Row) {
    const labels = row.name && row.name in NAMES ? NAMES[row.name as keyof typeof NAMES] : null;
    const actor = row.actor && row.actor in ACTORS ? ACTORS[row.actor as keyof typeof ACTORS] : null;
    return {
        type: "registry",
        id: `${row.kind}/${row.key}`,
        attributes: {
            kind: row.kind,
            key: row.key,
            source: row.source,
            type: row.type,
            name: row.name,
            labels,
            actor: row.actor,
            actorLabels: actor,
            status: row.status,
            pending: row.pending ? row.pending.split(",") : [],
            work: row.work,
            expression: row.expression,
            language: row.language,
            date: day(row.date),
            version: day(row.version),
            number: row.number,
            title: row.title,
            url: row.url,
            file: row.file,
            seenAt: row.seenAt,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        links: { self: self(row) },
    };
}

// GET /registry
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["kind", "source", "type", "name", "actor", "status", "pending", "language", "work", "number", "title"]);
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where: Prisma.SourceDocumentWhereInput = {};
        if (filter.kind) where.kind = { in: list("filter[kind]", filter.kind, KINDS) };
        if (filter.type) where.type = { in: list("filter[type]", filter.type, TYPES) };
        if (filter.name) where.name = { in: list("filter[name]", filter.name, Object.keys(NAMES)) };
        if (filter.actor) where.actor = { in: list("filter[actor]", filter.actor, Object.keys(ACTORS)) };
        if (filter.status) where.status = { in: list("filter[status]", filter.status, STATUSES) };
        if (filter.pending) where.pending = { contains: filter.pending };
        if (filter.source) where.source = { in: filter.source.split(",").map((source) => source.trim()) };
        if (filter.language) where.language = { in: filter.language.split(",").map((language) => language.trim()) };
        if (filter.work) where.work = filter.work;
        if (filter.number) where.number = { contains: filter.number };
        if (filter.title) where.title = { contains: filter.title, mode: "insensitive" };

        const orderBy = sorting(request.query, SORTS, "kind,key").map(([field, direction]): Prisma.SourceDocumentOrderByWithRelationInput => {
            if (field === "updated") return { updatedAt: direction };
            if (field === "date" || field === "version") return { [field]: { sort: direction, nulls: "last" } };
            return { [field]: direction };
        });

        const [rows, total] = await Promise.all([
            database.sourceDocument.findMany({ where, orderBy, skip: (number - 1) * size, take: size }),
            database.sourceDocument.count({ where }),
        ]);

        send(response, { ...paging("/registry", request.query, number, size, total), data: rows.map(resource) });
    }),
);

// GET /registry/counts: the registry grouped by type, name, source, kind, language and status —
// every combination that holds documents, with its count. Not paginated: the combinations are
// a few hundred at most.
router.get(
    "/counts",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => name !== "filter");
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...].`);
        const filter = group(request.query, "filter", ["kind", "source", "type", "status"]);
        const where: Prisma.SourceDocumentWhereInput = {};
        if (filter.kind) where.kind = { in: list("filter[kind]", filter.kind, KINDS) };
        if (filter.type) where.type = { in: list("filter[type]", filter.type, TYPES) };
        if (filter.status) where.status = { in: list("filter[status]", filter.status, STATUSES) };
        if (filter.source) where.source = { in: filter.source.split(",").map((source) => source.trim()) };

        // The registry's own groups, and the FRBR spine it points into: the identities and the
        // stored artifacts beside the provenance, for the backoffice's overview.
        const [groups, works, expressions, manifestations] = await Promise.all([
            database.sourceDocument.groupBy({
                by: ["type", "name", "source", "kind", "language", "status"],
                where,
                _count: { _all: true },
                orderBy: [{ type: "asc" }, { name: "asc" }, { source: "asc" }, { kind: "asc" }, { language: "asc" }, { status: "asc" }],
            }),
            database.aknWork.count(),
            database.aknExpression.count(),
            database.aknManifestation.count(),
        ]);
        const data = groups.map((row) => ({
            type: "registryCounts",
            id: [row.type ?? "-", row.name ?? "-", row.source, row.kind, row.language ?? "-", row.status].join("/"),
            attributes: {
                documentType: row.type,
                name: row.name,
                source: row.source,
                kind: row.kind,
                language: row.language,
                status: row.status,
                count: row._count._all,
            },
        }));
        const total = data.reduce((sum, row) => sum + row.attributes.count, 0);
        send(response, { meta: { total, spine: { works, expressions, manifestations } }, links: { self: "/registry/counts" }, data });
    }),
);

// GET /registry/:kind/*key: one document, by its source model and that model's own key.
router.get(
    "/:kind/*key",
    handler(async (request, response) => {
        const { kind } = request.params as { kind: string };
        const segments = (request.params as unknown as { key: string[] }).key;
        if (!(KINDS as readonly string[]).includes(kind)) throw new ApiError(404, "Not found", `No kind "${kind}"; expected one of: ${KINDS.join(", ")}.`);
        const key = segments.join("/");
        const row = await database.sourceDocument.findUnique({ where: { kind_key: { kind, key } } });
        if (!row) throw new ApiError(404, "Not found", `No ${kind} "${key}" in the registry.`);
        const document = resource(row);
        send(response, { data: document, links: { self: document.links.self } });
    }),
);

export default router;
