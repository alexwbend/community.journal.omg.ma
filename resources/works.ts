import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The vocabulary is core's (core/services/akn/vocabulary.ts).
import { ACTORS, LANGUAGES, NAMES, TYPES, expressionIri, parseWorkIri, type Language } from "../core/services/akn/vocabulary";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The work hub, as JSON:API 1.1, described by /openapi.yaml: one legal work and all its
// expressions across sources — the explorer's work page. Read-only: core writes everything it
// joins. A work's expressions are three kinds of registry rows (SourceDocument):
//   original    rows whose own Work IRI is this work (the registry collector minted it)
//   repost      rows the hub stage attached to it (WorkResolution, `attached`): adala's consolidated
//               versions, the regulator and procurement portals' copies of a national act
//   attachment  the publication of the act that carries this work as its attachment (a dahir and
//               the law it promulgates: WorkRelation `hasAttachment`)
// And its relations, out and in (WorkRelation), resolved or not.
const router = express.Router();

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

type Source = Prisma.SourceDocumentGetPayload<object>;
type Relation = Prisma.WorkRelationGetPayload<object>;
type Stored = Prisma.AknManifestationGetPayload<object>;
type Role = "original" | "repost" | "attachment";

const encode = (iri: string) => iri.split("/").map(encodeURIComponent).join("/");
const workLink = (iri: string) => `/works${encode(iri)}`;
const registryLink = (row: { kind: string; key: string }) => `/registry/${row.kind}/${encode(row.key)}`;

function identity(iri: string) {
    const work = parseWorkIri(iri);
    if (!work) return null;
    return {
        iri,
        country: work.country,
        documentType: work.type,
        name: work.name,
        labels: NAMES[work.name],
        actor: work.actor ?? null,
        actorLabels: work.actor ? ACTORS[work.actor] : null,
        date: work.date,
        number: work.number,
    };
}

function expression(row: Source, role: Role, iri: string, resolution?: { expression: string | null; evidence: string | null }) {
    const language = row.language && row.language in LANGUAGES ? (row.language as Language) : null;
    const minted =
        role === "original" ? row.expression : role === "repost" ? (resolution?.expression ?? null) : language && row.version ? expressionIri(iri, language, day(row.version)!) : null;
    return {
        type: "expressions",
        id: `${row.kind}/${row.key}`,
        attributes: {
            role,
            expression: minted,
            evidence: role === "repost" ? (resolution?.evidence ?? null) : role === "attachment" ? "hasAttachment" : "registry",
            kind: row.kind,
            key: row.key,
            source: row.source,
            documentType: row.type,
            name: row.name,
            status: row.status,
            language: row.language,
            version: day(row.version),
            date: day(row.date),
            number: row.number,
            title: row.title,
            url: row.url,
            file: row.file,
            seenAt: row.seenAt,
        },
        links: { self: registryLink(row) },
    };
}

function relation(row: Relation) {
    return {
        type: "workRelations",
        id: `${row.subject} ${row.relation} ${row.target}`,
        attributes: {
            subject: row.subject,
            relation: row.relation,
            target: row.target,
            outcome: row.outcome,
            object: row.object,
            candidates: row.candidates,
            evidence: row.evidence,
            updatedAt: row.updatedAt,
        },
        links: { subject: workLink(row.subject), ...(row.object ? { object: workLink(row.object) } : {}) },
    };
}

// One serialization of an expression, from the lake's spine: the artifact in R2 and the gate's
// verdict on it. The id is the manifestation IRI (expression + format).
function manifestation(row: Stored) {
    const iri = `${row.expression}/${row.format}`;
    return {
        type: "manifestations",
        id: iri,
        attributes: {
            expression: row.expression,
            format: row.format,
            key: row.key,
            hash: row.hash,
            valid: row.valid,
            schemaError: row.schemaError,
            fidelity: row.fidelity === null ? null : Number(row.fidelity),
            precision: row.precision === null ? null : Number(row.precision),
            source: row.source,
            seededAt: row.seededAt,
            registryExpression: row.registryExpression,
            updatedAt: row.updatedAt,
        },
    };
}

// The time order of a work's expressions: version date, undated last; then language, source row.
function chronological(a: ReturnType<typeof expression>, b: ReturnType<typeof expression>) {
    const [x, y] = [a.attributes.version, b.attributes.version];
    if (x !== y) return x === null ? 1 : y === null ? -1 : x.localeCompare(y);
    return `${a.attributes.language}/${a.id}`.localeCompare(`${b.attributes.language}/${b.id}`);
}

// The expressions of every work, as one relation (SQL): what the listing groups and counts.
const EXPRESSIONS = Prisma.sql`
    SELECT s."work" AS work, s."kind", s."source" FROM "SourceDocument" s WHERE s."work" IS NOT NULL
    UNION ALL
    SELECT r."work", s."kind", s."source" FROM "WorkResolution" r JOIN "SourceDocument" s ON s."kind" = r."kind" AND s."key" = r."key"
        WHERE r."outcome" = 'attached' AND r."work" IS NOT NULL
    UNION ALL
    SELECT w."object", s."kind", s."source" FROM "WorkRelation" w JOIN "SourceDocument" s ON s."work" = w."subject"
        WHERE w."relation" = 'hasAttachment' AND w."object" IS NOT NULL`;

const SORTS = ["iri", "expressions"] as const;

// GET /works
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);
        const filter = group(request.query, "filter", ["type", "name", "actor"]);
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        // The IRI's slots: /akn/<country>/<type>/<name>/[<actor>/]<date>/<number> — split_part counts
        // the empty segment before the first slash, and a declared actor never reads as a date.
        const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
        if (filter.type) conditions.push(Prisma.sql`split_part(work, '/', 4) = ANY(${list("filter[type]", filter.type, TYPES)})`);
        if (filter.name) conditions.push(Prisma.sql`split_part(work, '/', 5) = ANY(${list("filter[name]", filter.name, Object.keys(NAMES))})`);
        if (filter.actor) conditions.push(Prisma.sql`split_part(work, '/', 6) = ANY(${list("filter[actor]", filter.actor, Object.keys(ACTORS))})`);
        const order = sorting(request.query, SORTS, "iri").map(([field, direction]) =>
            Prisma.raw(`${field === "iri" ? "work" : "expressions"} ${direction === "desc" ? "DESC" : "ASC"}`),
        );

        const rows = await database.$queryRaw<{ work: string; expressions: number; sources: string[]; total: number }[]>(Prisma.sql`
            WITH expressions AS (${EXPRESSIONS})
            SELECT work, count(*)::int AS expressions, array_agg(DISTINCT source ORDER BY source) AS sources, (count(*) OVER ())::int AS total
            FROM expressions
            WHERE ${Prisma.join(conditions, " AND ")}
            GROUP BY work
            ORDER BY ${Prisma.join([...order, Prisma.raw("work ASC")], ", ")}
            LIMIT ${size} OFFSET ${(number - 1) * size}`);
        let total = rows[0]?.total;
        if (total === undefined) {
            // Past the last page the window has no row to ride on: count on its own.
            const [counted] = await database.$queryRaw<{ total: number }[]>(Prisma.sql`
                WITH expressions AS (${EXPRESSIONS})
                SELECT count(DISTINCT work)::int AS total FROM expressions WHERE ${Prisma.join(conditions, " AND ")}`);
            total = counted?.total ?? 0;
        }

        send(response, {
            ...paging("/works", request.query, number, size, total),
            data: rows.map((row) => ({
                type: "works",
                id: row.work,
                attributes: { ...identity(row.work), iri: row.work, expressions: row.expressions, sources: row.sources },
                links: { self: workLink(row.work) },
            })),
        });
    }),
);

// GET /works/*iri: one work, its IRI as the path (/works/akn/ma/act/dahir/2014-08-22/1-14-146).
router.get(
    "/*iri",
    handler(async (request, response) => {
        const segments = (request.params as unknown as { iri: string[] }).iri;
        const iri = `/${segments.join("/")}`;
        const work = identity(iri);
        if (!work) throw new ApiError(404, "Not found", `"${iri}" is not a Work IRI of the vocabulary: /akn/ma/<type>/<name>/[<actor>/]<date>/<number>.`);

        const [originals, attached, carriers, out, into, pending] = await Promise.all([
            database.sourceDocument.findMany({ where: { work: iri } }),
            database.workResolution.findMany({ where: { work: iri, outcome: "attached" } }),
            database.workRelation.findMany({ where: { relation: "hasAttachment", object: iri }, select: { subject: true } }),
            database.workRelation.findMany({ where: { subject: iri }, orderBy: [{ relation: "asc" }, { target: "asc" }] }),
            database.workRelation.findMany({
                where: { OR: [{ object: iri }, { outcome: "ambiguous", candidates: { has: iri } }] },
                orderBy: [{ relation: "asc" }, { subject: "asc" }],
            }),
            // Reposts that could be this work's, among others: the review queue's view from here.
            database.workResolution.findMany({ where: { outcome: "ambiguous", candidates: { has: iri } }, orderBy: [{ kind: "asc" }, { key: "asc" }] }),
        ]);
        const [reposts, carried] = await Promise.all([
            attached.length ? database.sourceDocument.findMany({ where: { OR: attached.map(({ kind, key }) => ({ kind, key })) } }) : [],
            carriers.length ? database.sourceDocument.findMany({ where: { work: { in: carriers.map((row) => row.subject) } } }) : [],
        ]);
        if (originals.length + reposts.length + carried.length + out.length + into.length === 0) {
            throw new ApiError(404, "Not found", `No work "${iri}" in the corpus.`);
        }

        const resolutions = new Map(attached.map((row) => [`${row.kind}/${row.key}`, row]));
        const expressions = [
            ...originals.map((row) => expression(row, "original", iri)),
            ...reposts.map((row) => expression(row, "repost", iri, resolutions.get(`${row.kind}/${row.key}`))),
            ...carried.map((row) => expression(row, "attachment", iri)),
        ].sort(chronological);
        const relationsOut = out.map(relation);
        const relationsIn = into.map(relation);
        const identifier = (resource: { type: string; id: string }) => ({ type: resource.type, id: resource.id });

        // The lake's artifacts under those expressions: one manifestation per (expression, format).
        // A row without a minted expression IRI has no artifact yet.
        const expressionIris = [...new Set(expressions.map((row) => row.attributes.expression).filter((value): value is string => value !== null))];
        const stored = expressionIris.length
            ? await database.aknManifestation.findMany({ where: { expression: { in: expressionIris } }, orderBy: [{ expression: "asc" }, { format: "asc" }] })
            : [];
        const manifestations = stored.map(manifestation);
        const under = new Map<string, ReturnType<typeof manifestation>[]>();
        for (const row of manifestations) {
            const list = under.get(row.attributes.expression) ?? [];
            list.push(row);
            under.set(row.attributes.expression, list);
        }
        const withArtifacts = expressions.map((row) => ({
            ...row,
            relationships: {
                manifestations: {
                    data: (row.attributes.expression ? (under.get(row.attributes.expression) ?? []) : []).map(identifier),
                },
            },
        }));

        send(response, {
            data: {
                type: "works",
                id: iri,
                attributes: {
                    ...work,
                    expressions: expressions.length,
                    manifestations: manifestations.length,
                    sources: [...new Set(expressions.map((row) => row.attributes.source))].sort(),
                    languages: [...new Set(expressions.map((row) => row.attributes.language).filter(Boolean))].sort(),
                },
                relationships: {
                    expressions: { data: expressions.map(identifier) },
                    relationsOut: { data: relationsOut.map(identifier) },
                    relationsIn: { data: relationsIn.map(identifier) },
                },
                links: { self: workLink(iri) },
            },
            included: [...withArtifacts, ...manifestations, ...new Map([...relationsOut, ...relationsIn].map((row) => [row.id, row])).values()],
            meta: {
                // Reposts the hub could not attach because this work and others answered: for review.
                ambiguous: pending.map((row) => ({ kind: row.kind, key: row.key, reason: row.reason, candidates: row.candidates, registry: registryLink(row) })),
            },
            links: { self: workLink(iri) },
        });
    }),
);

export default router;
