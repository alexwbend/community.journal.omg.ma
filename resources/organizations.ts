import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { presentation } from "../services/identity/verify";
import { digest as digestOf, matches, type WatchlistFacts } from "../services/regulators/matching";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, paging, send, sorting } from "./jsonapi";
import { documentsWhere } from "./regulators";

// The organizations' own side of the regulatory watch (RFC-0002): who reads the corpus, what they
// watch, and what they did with each document. JSON:API 1.1, described by /openapi.yaml, except
// the digest (a report, like /pipeline) and the CSV export.
//
// Identity is Keycloak's: every route here needs a verified token (services/identity/verify.ts),
// and `subject` is its `sub`. The organization's role is ours (core's Membership model), because
// Keycloak knows users, not tenants. A caller who is not a member learns nothing: the organization
// answers 404, like another account's conversation does on /chat.
//
// The document reads are public elsewhere (/regulators); this surface adds the organization's
// reading of them: its triage state, its assignee, its notes, and which of its watchlists matched.
const router = express.Router();

const SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;
const STATES = ["new", "reading", "action", "dismissed", "archived"] as const;
type State = (typeof STATES)[number];
const SORTS = ["date", "title", "portal"] as const;
const MAX_NOTES = 500;
const NOTE_LENGTH = 10_000;

async function account(request: express.Request): Promise<{ subject: string; roles: string[] }> {
    const presented = await presentation(request);
    if ("refusal" in presented) {
        throw new ApiError(401, "Unauthenticated", `This surface needs a signed-in account; ${presented.refusal}.`);
    }
    return presented.account;
}

// The caller's place in an organization: its role there, or null when the organization is
// missing or the caller is not one of its members. The two are the same answer on purpose: a
// foreign organization must not be distinguishable from a missing one. Exported for the
// tenancy test (resources/organizations.integration.test.ts), which proves it on a database.
export async function membership(subject: string, slug: string) {
    const organization = await database.organization.findUnique({ where: { slug } });
    if (!organization) return null;
    const row = await database.membership.findUnique({
        where: { organizationId_subject: { organizationId: organization.id, subject } },
    });
    if (!row) return null;
    return { organization, role: row.role };
}

// The caller as a member of the organization named by the path, or the refusal.
async function member(request: express.Request) {
    const { subject } = await account(request);
    const slug = request.params.slug as string;
    const found = await membership(subject, slug);
    if (!found) throw new ApiError(404, "Not found", `No organization "${slug}".`);
    return { subject, ...found };
}

function readAttributes(request: express.Request, type: string, id?: string): Record<string, unknown> {
    const refused = (detail: string) => new ApiError(400, "Invalid document", detail);
    const data = (request.body ?? {}) as { data?: unknown };
    if (typeof data.data !== "object" || data.data === null || Array.isArray(data.data)) {
        throw refused("The body must carry a JSON:API document: { data: { type, attributes } }.");
    }
    const document = data.data as Record<string, unknown>;
    if (document.type !== type) throw refused(`This document's type is "${type}".`);
    if (id !== undefined && document.id !== undefined && document.id !== id) {
        throw refused(`The document's id must be "${id}".`);
    }
    if (typeof document.attributes !== "object" || document.attributes === null || Array.isArray(document.attributes)) {
        throw refused("The document carries its attributes: { data: { type, attributes } }.");
    }
    return document.attributes as Record<string, unknown>;
}

// A unique constraint lost to a concurrent request is the same answer as the pre-check: 409.
function conflict(error: unknown, detail: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "Conflict", detail);
    }
    throw error;
}

const strings = (value: unknown, field: string, limit: number): string[] => {
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
        throw new ApiError(400, "Invalid attribute", `${field} is a list of strings.`);
    }
    const entries = (value as string[]).map((entry) => entry.trim()).filter(Boolean);
    if (entries.length > limit || entries.some((entry) => entry.length > 200)) {
        throw new ApiError(400, "Invalid attribute", `${field} holds at most ${limit} entries of 200 characters.`);
    }
    return [...new Set(entries)];
};

// ── organizations ────────────────────────────────────────────────────────────────────────────

function organizationResource(organization: { slug: string; name: string }, role: string) {
    return { type: "organizations", id: organization.slug, attributes: { slug: organization.slug, name: organization.name, role } };
}

// GET /organizations: the caller's organizations. Few by nature: no paging.
router.get(
    "/",
    handler(async (request, response) => {
        const { subject } = await account(request);
        const memberships = await database.membership.findMany({
            where: { subject },
            include: { Organization: true },
            orderBy: { createdAt: "asc" },
        });
        send(response, { data: memberships.map((membership) => organizationResource(membership.Organization, membership.role)) });
    }),
);

// POST /organizations: create one; the caller becomes its owner.
router.post(
    "/",
    handler(async (request, response) => {
        const { subject } = await account(request);
        const attributes = readAttributes(request, "organizations");
        const slug = typeof attributes.slug === "string" ? attributes.slug.trim() : "";
        const name = typeof attributes.name === "string" ? attributes.name.trim() : "";
        if (!SLUG.test(slug)) throw new ApiError(400, "Invalid attribute", "slug is 2 to 63 characters of a-z, 0-9 and -, starting with a letter or digit.");
        if (!name || name.length > 120) throw new ApiError(400, "Invalid attribute", "name is 1 to 120 characters.");
        if (await database.organization.findUnique({ where: { slug } })) throw new ApiError(409, "Conflict", `Organization "${slug}" exists.`);
        const created = await database.organization
            .create({ data: { slug, name, Memberships: { create: { subject, role: "owner" } } } })
            .catch((error: unknown) => conflict(error, `Organization "${slug}" exists.`));
        send(response, { data: organizationResource(created, "owner") }, 201);
    }),
);

// GET /organizations/{slug}: one organization the caller belongs to.
router.get(
    "/:slug",
    handler(async (request, response) => {
        const { organization, role } = await member(request);
        send(response, { data: organizationResource(organization, role) });
    }),
);

// ── watchlists ──────────────────────────────────────────────────────────────────────────────

function watchlist(row: { id: string; name: string; portal: string | null; sections: string[]; keywords: string[]; createdAt: Date; updatedAt: Date }) {
    return {
        type: "watchlists",
        id: row.id,
        attributes: {
            name: row.name,
            portal: row.portal,
            sections: row.sections,
            keywords: row.keywords,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
    };
}

router.get(
    "/:slug/watchlists",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const rows = await database.watchlist.findMany({ where: { organizationId: organization.id }, orderBy: { name: "asc" } });
        send(response, { data: rows.map(watchlist) });
    }),
);

// POST /organizations/{slug}/watchlists: { name, portal?, sections?, keywords? }.
router.post(
    "/:slug/watchlists",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const attributes = readAttributes(request, "watchlists");
        const name = typeof attributes.name === "string" ? attributes.name.trim() : "";
        if (!name || name.length > 120) throw new ApiError(400, "Invalid attribute", "name is 1 to 120 characters.");
        const portal = attributes.portal === undefined || attributes.portal === null ? null : String(attributes.portal).trim();
        if (portal !== null && !/^[a-z0-9.-]+$/.test(portal)) throw new ApiError(400, "Invalid attribute", "portal is a portal key, such as bam.ma, or null.");
        const sections = attributes.sections === undefined ? [] : strings(attributes.sections, "sections", 50);
        const keywords = attributes.keywords === undefined ? [] : strings(attributes.keywords, "keywords", 50);
        if (await database.watchlist.findUnique({ where: { organizationId_name: { organizationId: organization.id, name } } })) {
            throw new ApiError(409, "Conflict", `A watchlist named "${name}" exists.`);
        }
        const row = await database.watchlist
            .create({ data: { organizationId: organization.id, name, portal, sections, keywords } })
            .catch((error: unknown) => conflict(error, `A watchlist named "${name}" exists.`));
        send(response, { data: watchlist(row) }, 201);
    }),
);

// DELETE /organizations/{slug}/watchlists/{id}: owners only.
router.delete(
    "/:slug/watchlists/:id",
    handler(async (request, response) => {
        const { organization, role } = await member(request);
        if (role !== "owner") throw new ApiError(403, "Forbidden", "Only an owner removes a watchlist.");
        const removed = await database.watchlist.deleteMany({ where: { id: request.params.id as string, organizationId: organization.id } });
        if (removed.count === 0) throw new ApiError(404, "Not found", "No such watchlist.");
        response.status(204).end();
    }),
);

// ── the inbox: documents as this organization reads them ────────────────────────────────────

// The inbox lists documents without their text layer; a detail carries it.
type DocumentRow = Omit<Awaited<ReturnType<typeof database.regulatorDocument.findFirstOrThrow>>, "text"> & { text?: string | null };
type TriageRow = Prisma.RegulatorTriageGetPayload<{ include: { Notes: true } }>;

function key(row: { portal: string; id?: string; documentId?: string }) {
    return `${row.portal}/${row.documentId ?? row.id}`;
}

// The organization's watchlists as the matcher reads them.
function facts(watchlists: { name: string; portal: string | null; sections: string[]; keywords: string[] }[]): (WatchlistFacts & { name: string })[] {
    return watchlists.map((row) => ({ name: row.name, portal: row.portal, sections: row.sections, keywords: row.keywords }));
}

function matched(profile: ReturnType<typeof facts>, document: DocumentRow): string[] {
    return profile.filter((watchlist) => matches(watchlist, document)).map((watchlist) => watchlist.name);
}

function inboxResource(slug: string, document: DocumentRow, triage: TriageRow | null | undefined, profile: ReturnType<typeof facts>) {
    return {
        type: "regulator-documents",
        id: key(document),
        attributes: {
            portal: document.portal,
            documentId: document.id,
            title: document.title,
            section: document.section,
            date: document.date,
            url: document.url,
            kind: document.kind,
            hasText: (document.textChars ?? 0) > 0,
            changed: document.change !== null,
            changedAt: document.changedAt,
            state: triage?.state ?? "new",
            assignee: triage?.assignee ?? null,
            watchlists: matched(profile, document),
            notes: triage?.Notes.length ?? 0,
            updatedAt: triage?.updatedAt ?? null,
        },
        links: { self: `/organizations/${slug}/documents/${encodeURIComponent(document.portal)}/${encodeURIComponent(document.id)}` },
    };
}

// The state filter: "new" is the absence of a triage row; the rest are its states.
function stateWhere(organizationId: string, states: State[]): Prisma.RegulatorDocumentWhereInput {
    const conditions: Prisma.RegulatorDocumentWhereInput[] = [];
    if (states.includes("new")) conditions.push({ Triage: { none: { organizationId } } });
    const known = states.filter((state) => state !== "new");
    if (known.length) conditions.push({ Triage: { some: { organizationId, state: { in: known } } } });
    return conditions.length ? { OR: conditions } : {};
}

function inboxWhere(request: express.Request, organizationId: string): Prisma.RegulatorDocumentWhereInput {
    const filter = group(request.query, "filter", ["state"]);
    const condition = documentsWhere(request.query, ["state"]);
    const states = filter.state === undefined
        ? []
        : filter.state.split(",").map((value) => value.trim()).filter(Boolean);
    if (filter.state !== undefined && states.length === 0) throw badParameter("filter[state]", "filter[state] names at least one state.");
    for (const state of states) {
        if (!(STATES as readonly string[]).includes(state)) {
            throw badParameter("filter[state]", `Invalid state "${state}"; expected ${STATES.join(", ")}.`);
        }
    }
    return states.length ? { AND: [condition, stateWhere(organizationId, states as State[])] } : condition;
}

function inboxOrder(query: express.Request["query"]) {
    return sorting(query, SORTS, "-date").map(
        ([field, direction]) =>
            (field === "date"
                ? { date: { sort: direction, nulls: "last" as const } }
                : field === "portal"
                  ? { portal: direction }
                  : { title: direction }) as Prisma.RegulatorDocumentOrderByWithRelationInput,
    );
}

// GET /organizations/{slug}/documents: the corpus as this organization reads it, triage merged in.
router.get(
    "/:slug/documents",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where = inboxWhere(request, organization.id);
        const [rows, total, watchlists] = await Promise.all([
            database.regulatorDocument.findMany({ where, orderBy: inboxOrder(request.query), skip: (number - 1) * size, take: size, omit: { text: true } }),
            database.regulatorDocument.count({ where }),
            database.watchlist.findMany({ where: { organizationId: organization.id } }),
        ]);
        const triage = rows.length
            ? await database.regulatorTriage.findMany({
                  where: { organizationId: organization.id, OR: rows.map((row) => ({ portal: row.portal, documentId: row.id })) },
                  include: { Notes: true },
              })
            : [];
        const readings = new Map(triage.map((row) => [key(row), row]));
        send(response, {
            ...paging(`/organizations/${organization.slug}/documents`, request.query, number, size, total),
            data: rows.map((row) => inboxResource(organization.slug, row, readings.get(key(row)), facts(watchlists))),
            meta: { total, watchlists: watchlists.length },
        });
    }),
);

// GET /organizations/{slug}/documents/{portal}/{id}: one document, its reading, and its notes.
router.get(
    "/:slug/documents/:portal/:id",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const document = await database.regulatorDocument.findUnique({
            where: { portal_id: { portal: request.params.portal as string, id: request.params.id as string } },
        });
        if (!document) throw new ApiError(404, "Not found", `No regulator document ${request.params.portal}/${request.params.id}.`);
        const [triage, watchlists] = await Promise.all([
            database.regulatorTriage.findUnique({
                where: { organizationId_portal_documentId: { organizationId: organization.id, portal: document.portal, documentId: document.id } },
                include: { Notes: { orderBy: { createdAt: "asc" } } },
            }),
            database.watchlist.findMany({ where: { organizationId: organization.id } }),
        ]);
        const resource = inboxResource(organization.slug, document, triage, facts(watchlists));
        send(response, {
            data: {
                ...resource,
                attributes: {
                    ...resource.attributes,
                    text: document.text,
                    notesList: (triage?.Notes ?? []).map((note) => ({ id: note.id, subject: note.subject, body: note.body, createdAt: note.createdAt })),
                },
            },
        });
    }),
);

// PATCH /organizations/{slug}/documents/{portal}/{id}: triage it { state?, assignee? }.
router.patch(
    "/:slug/documents/:portal/:id",
    handler(async (request, response) => {
        const { organization, subject } = await member(request);
        const document = await database.regulatorDocument.findUnique({
            where: { portal_id: { portal: request.params.portal as string, id: request.params.id as string } },
        });
        if (!document) throw new ApiError(404, "Not found", `No regulator document ${request.params.portal}/${request.params.id}.`);
        const attributes = readAttributes(request, "triage", key(document));
        const change: { state?: State; assignee?: string | null } = {};
        if (attributes.state !== undefined) {
            if (typeof attributes.state !== "string" || !(STATES as readonly string[]).includes(attributes.state)) {
                throw new ApiError(400, "Invalid attribute", `state is one of ${STATES.join(", ")}.`);
            }
            change.state = attributes.state as State;
        }
        if (attributes.assignee !== undefined) {
            if (attributes.assignee === null) change.assignee = null;
            else if (attributes.assignee === "@me") change.assignee = subject;
            else if (typeof attributes.assignee === "string" && attributes.assignee.trim()) change.assignee = attributes.assignee.trim();
            else throw new ApiError(400, "Invalid attribute", "assignee is an account subject, @me for the caller, or null to unassign.");
        }
        if (change.state === undefined && change.assignee === undefined) {
            throw new ApiError(400, "Invalid attribute", "Nothing to change: send state, assignee, or both.");
        }
        const row = await database.regulatorTriage.upsert({
            where: { organizationId_portal_documentId: { organizationId: organization.id, portal: document.portal, documentId: document.id } },
            create: { organizationId: organization.id, portal: document.portal, documentId: document.id, state: change.state ?? "new", assignee: change.assignee ?? null },
            update: change,
            include: { Notes: true },
        });
        send(response, {
            data: { type: "triage", id: row.id, attributes: { state: row.state, assignee: row.assignee, updatedAt: row.updatedAt } },
        });
    }),
);

// POST /organizations/{slug}/documents/{portal}/{id}/notes: { body }.
router.post(
    "/:slug/documents/:portal/:id/notes",
    handler(async (request, response) => {
        const { organization, subject } = await member(request);
        const document = await database.regulatorDocument.findUnique({
            where: { portal_id: { portal: request.params.portal as string, id: request.params.id as string } },
        });
        if (!document) throw new ApiError(404, "Not found", `No regulator document ${request.params.portal}/${request.params.id}.`);
        const attributes = readAttributes(request, "notes");
        const body = typeof attributes.body === "string" ? attributes.body.trim() : "";
        if (!body || body.length > NOTE_LENGTH) throw new ApiError(400, "Invalid attribute", `body is 1 to ${NOTE_LENGTH} characters.`);
        const triage = await database.regulatorTriage.upsert({
            where: { organizationId_portal_documentId: { organizationId: organization.id, portal: document.portal, documentId: document.id } },
            create: { organizationId: organization.id, portal: document.portal, documentId: document.id, state: "new", assignee: subject },
            update: {},
        });
        const count = await database.regulatorNote.count({ where: { triageId: triage.id } });
        if (count >= MAX_NOTES) throw new ApiError(409, "Conflict", `A document carries at most ${MAX_NOTES} notes.`);
        const note = await database.regulatorNote.create({ data: { triageId: triage.id, subject, body } });
        send(response, { data: { type: "notes", id: note.id, attributes: { subject: note.subject, body: note.body, createdAt: note.createdAt } } }, 201);
    }),
);

// ── the digest and the export ───────────────────────────────────────────────────────────────

// The documents of a window that match any of the organization's watchlists. No watchlist yet:
// every document counts, so a first visit shows the corpus instead of an empty page.
async function watched(organizationId: string, days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const [watchlists, documents] = await Promise.all([
        database.watchlist.findMany({ where: { organizationId } }),
        database.regulatorDocument.findMany({
            where: { OR: [{ date: { gte: since } }, { date: null, seenAt: { gte: since } }] },
            orderBy: [{ date: { sort: "desc", nulls: "last" } }, { portal: "asc" }, { id: "asc" }],
            omit: { text: true },
        }),
    ]);
    const profile = facts(watchlists);
    const kept = profile.length === 0 ? documents : documents.filter((document) => matched(profile, document).length > 0);
    return { watchlists: watchlists.length, documents: kept, digest: digestOf(kept, days, now) };
}

// GET /organizations/{slug}/digest?days=7: what changed, per portal (plain JSON: a report, like
// /pipeline, not a JSON:API resource).
router.get(
    "/:slug/digest",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const days = integer("days", typeof request.query.days === "string" ? request.query.days : undefined, 7, 90);
        const { watchlists, documents, digest } = await watched(organization.id, days);
        response.json({
            since: digest.since,
            days,
            portals: digest.portals,
            watchlists,
            documents: documents.slice(0, 200).map((document) => ({
                portal: document.portal,
                documentId: document.id,
                title: document.title,
                section: document.section,
                kind: document.kind,
                date: document.date,
                url: document.url,
                changedAt: document.changedAt,
            })),
            total: documents.length,
        });
    }),
);

// A CSV cell: quoted when it carries a comma, quote or line break, and neutralised when it
// starts with a spreadsheet formula character (=, +, -, @), so a title can never run as one.
const cell = (value: unknown): string => {
    let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// GET /organizations/{slug}/export.csv?days=7: the watched documents of the window as CSV, for a
// spreadsheet or an audit file. Plain text, not JSON:API.
router.get(
    "/:slug/export.csv",
    handler(async (request, response) => {
        const { organization } = await member(request);
        const days = integer("days", typeof request.query.days === "string" ? request.query.days : undefined, 7, 90);
        const { documents } = await watched(organization.id, days);
        const header = ["portal", "documentId", "title", "section", "kind", "date", "changedAt", "url"];
        const lines = documents.slice(0, 10_000).map((document) =>
            [document.portal, document.id, document.title, document.section, document.kind, document.date, document.changedAt, document.url].map(cell).join(","),
        );
        response
            .type("text/csv; charset=utf-8")
            .set("Content-Disposition", `attachment; filename="regulatory-watch-${organization.slug}-${days}d.csv"`)
            .send([header.join(","), ...lines].join("\n"));
    }),
);

export default router;
