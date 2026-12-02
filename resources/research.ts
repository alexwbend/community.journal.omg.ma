import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, paging, send, sorting } from "./jsonapi";

// The site's research projects — what journal.omg.ma itself researches, maintained from the
// backoffice — as JSON:API 1.1 (https://jsonapi.org/format/), described by /openapi.yaml. Not
// corpus: issues, texts and flags belong to core, the only writer of the database this api reads,
// while a research project is site content the api writes here for the backoffice, so the
// research page (/research in the application) reads the active ones as they stand. Until the api
// authenticates on its own (the keys and authentication workload), the writes are guarded only by
// the application: /backoffice checks the user, the api trusts the request that reached it.
const router = express.Router();

const SORTS = ["position"] as const;
const FIELDS = ["title", "description", "url", "body", "active", "position"] as const;

// The id of a research project, as the database forms it: a uuid.
const ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function find(id: string) {
    return database.researchProject.findUnique({ where: { id } });
}

type Row = NonNullable<Awaited<ReturnType<typeof find>>>;

function path(id: string) {
    return `/research-projects/${id}`;
}

function resource(row: Row, withBody = false) {
    return {
        type: "research-projects",
        id: row.id,
        attributes: {
            title: row.title,
            description: row.description,
            url: row.url,
            active: row.active,
            position: row.position,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            // The project's page belongs to the project, not to the pitch on the cards: collections
            // omit it, as the texts' lists omit their lines; the page and the backoffice's edit
            // form read the single resource.
            ...(withBody ? { body: row.body } : {}),
        },
        links: { self: path(row.id) },
    };
}

// GET /research-projects: all of them, or only the page's (`filter[active]=true`) in their order.
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["active"]);
        const page = group(request.query, "page", ["number", "size"]);
        if (filter.active !== undefined && filter.active !== "true" && filter.active !== "false") {
            throw badParameter("filter[active]", 'filter[active] takes "true" or "false".');
        }
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        const orderBy = sorting(request.query, SORTS, "position").map(
            ([field, direction]) => ({ [field]: direction }) as { position: "asc" | "desc" },
        );

        const where: Prisma.ResearchProjectWhereInput = {};
        if (filter.active !== undefined) where.active = filter.active === "true";

        const [rows, total] = await Promise.all([
            database.researchProject.findMany({ where, orderBy, skip: (number - 1) * size, take: size }),
            database.researchProject.count({ where }),
        ]);

        send(response, {
            ...paging("/research-projects", request.query, number, size, total),
            data: rows.map((row) => resource(row)),
        });
    }),
);

// The writeable attributes of a research project, as POST and PATCH carry them: `title` what it is
// called, `description` what it is after, `url` a link to more about it, `body` its page (markdown,
// rendered by the site; null when the card is all there is), `active` whether the research page
// shows it, `position` its place in the page's order. Whatever a request omits stays as the row
// has it (create: the defaults).
type Change = {
    title?: string;
    description?: string | null;
    url?: string | null;
    body?: string | null;
    active?: boolean;
    position?: number;
};

// A request's data.attributes, as data: { type, attributes } on create, data: { id, type,
// attributes } on change. JSON:API words, read plainly: an attribute left out is left alone, an
// explicit null clears it (title and position are never null; they are refused).
function attributes(request: express.Request, id?: string): Change {
    const refused = (detail: string) => new ApiError(400, "Invalid document", detail);
    const data = (request.body ?? {}) as { data?: unknown };
    if (typeof data.data !== "object" || data.data === null || Array.isArray(data.data)) {
        throw refused("The body must carry a JSON:API document: { data: { id, type, attributes } }.");
    }
    const project = data.data as Record<string, unknown>;
    if (project.type !== "research-projects") {
        throw refused('A research project document\'s type is "research-projects".');
    }
    if (id !== undefined && project.id !== id) {
        throw refused(`The document's id must be the research project's: "${id}".`);
    }
    if (typeof project.attributes !== "object" || project.attributes === null || Array.isArray(project.attributes)) {
        throw refused("A research project document carries its attributes: { data: { type, attributes } }.");
    }
    const given = project.attributes as Record<string, unknown>;

    for (const field of Object.keys(given)) {
        if (!(FIELDS as readonly string[]).includes(field)) {
            throw refused(`Unknown attribute "${field}"; a research project carries: ${FIELDS.join(", ")}.`);
        }
    }

    const change: Change = {};
    if ("title" in given) {
        if (typeof given.title !== "string" || !given.title.trim()) throw refused("A research project needs a title.");
        change.title = given.title.trim();
    }
    if ("description" in given) {
        if (given.description === null) change.description = null;
        else if (typeof given.description !== "string") throw refused("description is its paragraph; null clears it.");
        else change.description = given.description.trim() || null;
    }
    if ("url" in given) {
        if (given.url === null) {
            change.url = null;
        } else if (typeof given.url !== "string") {
            throw refused("url is a link to more about the project; null clears it.");
        } else {
            const trimmed = given.url.trim();
            if (!trimmed) {
                change.url = null;
            } else {
                let parsed: URL;
                try {
                    parsed = new URL(trimmed);
                } catch {
                    throw refused(`url must be a URL: "${trimmed}".`);
                }
                if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
                    throw refused(`url must be an http(s) URL: "${trimmed}".`);
                }
                change.url = parsed.toString();
            }
        }
    }
    if ("body" in given) {
        if (given.body === null) change.body = null;
        else if (typeof given.body !== "string") throw refused("body is the project's page, in markdown; null clears it.");
        else change.body = given.body.trim() || null;
    }
    if ("active" in given) {
        if (typeof given.active !== "boolean") throw refused("active is true or false.");
        change.active = given.active;
    }
    if ("position" in given) {
        if (typeof given.position !== "number" || !Number.isInteger(given.position) || given.position < 1) {
            throw refused("position is a whole number from 1.");
        }
        change.position = given.position;
    }
    return change;
}

// POST /research-projects: the backoffice adds what the site researches. A new project takes the
// last place in the page's order, unless the request says where.
router.post(
    "/",
    handler(async (request, response) => {
        const change = attributes(request);
        if (change.title === undefined) throw new ApiError(400, "Invalid document", "A research project needs a title.");

        const last = await database.researchProject.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
        const row = await database.researchProject.create({
            data: {
                title: change.title,
                description: change.description ?? null,
                url: change.url ?? null,
                body: change.body ?? null,
                active: change.active ?? true,
                position: change.position ?? (last?.position ?? 0) + 1,
            },
        });

        response.set("Location", path(row.id));
        send(response, { data: resource(row, true), links: { self: path(row.id) } }, 201);
    }),
);

// GET /research-projects/:id: one, for the page and the backoffice's forms.
router.get(
    "/:id",
    handler(async (request, response) => {
        const id = (request.params as Record<string, string>).id!;
        const row = ID.test(id) ? await find(id) : null;
        if (!row) throw new ApiError(404, "Not found", `No research project "${id}"; research projects are listed with their ids at /research-projects.`);
        send(response, { data: resource(row, true), links: { self: path(row.id) } });
    }),
);

// PATCH /research-projects/:id: the backoffice edits what the research page shows — the wording,
// the link, whether the page shows it at all, and its place in the order.
router.patch(
    "/:id",
    handler(async (request, response) => {
        const id = (request.params as Record<string, string>).id!;
        const row = ID.test(id) ? await find(id) : null;
        if (!row) throw new ApiError(404, "Not found", `No research project "${id}"; research projects are listed with their ids at /research-projects.`);
        const change = attributes(request, id);
        if (Object.keys(change).length === 0) throw new ApiError(400, "Invalid document", "The document carries no attribute to change.");
        const updated = await database.researchProject.update({ where: { id }, data: change });
        send(response, { data: resource(updated, true), links: { self: path(id) } });
    }),
);

// DELETE /research-projects/:id: the backoffice retires a project for good, whatever the stage of
// its work — deactivating keeps it listed (here, not on the page); deleting erases it.
router.delete(
    "/:id",
    handler(async (request, response) => {
        const id = (request.params as Record<string, string>).id!;
        const row = ID.test(id) ? await find(id) : null;
        if (!row) throw new ApiError(404, "Not found", `No research project "${id}"; research projects are listed with their ids at /research-projects.`);
        await database.researchProject.delete({ where: { id } });
        response.status(204).end();
    }),
);

export default router;
