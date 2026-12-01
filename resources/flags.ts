import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
// The editions, and the rules flags are raised by, are defined by core, which reads the indexes.
import { LANGUAGES } from "../core/sources/sgg.gov.ma/editions";
// The rules table is the vocabulary: /flags/rules serves it, and the filters are validated against it.
import { CODES, RULES, SEVERITIES } from "../core/services/flags/rules";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi";

// The flags core's stages raised, as JSON:API 1.1, described by /openapi.yaml. A flag is one rule one
// stage failed on one subject (an entry of an issue's index, or the text the entry announces); states
// are core's words (open, resolved, dismissed), and severity and codes come from core's rules table
// (/flags/rules). This api only reads them, and takes the person's decisions as orders for core's
// review stage (POST /flags/:id/decisions): core is the sole writer of a flag's state.
const router = express.Router();

const SUBJECTS = ["entry", "text"] as const;
const STATES = ["open", "resolved", "dismissed"] as const;
// `raised` is when the flag first stood; `-raised` shows what is newest. `issue` orders by the issue's
// number (the issue dates follow their numbers), then the subject position.
const SORTS = ["raised", "detected", "resolved", "code", "issue", "position"] as const;

// The code, severity and detail the flag rows list and read with; shared by the entries and texts
// resources, which show a subject's open flags.
type FlagRow = { code: string; severity: string; detail: Prisma.JsonValue | null };

// Open flags worst first: serious before warnings before notes, then by code.
const RANK: Record<string, number | undefined> = { serious: 0, warning: 1, note: 2 };
export function openFlags(flags: readonly FlagRow[]) {
    return [...flags]
        .sort((left, right) => (RANK[left.severity] ?? 9) - (RANK[right.severity] ?? 9) || left.code.localeCompare(right.code))
        .map((flag) => ({ code: flag.code, severity: flag.severity, detail: flag.detail ?? null }));
}

// What the queue reads of a flag's subject: the line the index reads (its title works for both
// subjects — an entry and its text carry the same line), and the text's state, when core has one.
const include = { Entry: { select: { title: true, textNumber: true, Text: { select: { state: true } } } } } as const;

type Row = Prisma.FlagGetPayload<{ include: typeof include }>;

function id(row: Pick<Row, "language" | "number" | "position">) {
    return `${row.language}/${row.number}/${row.position}`;
}

function subjectPath(row: Row) {
    const base = `${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`;
    return row.subject === "entry" ? `/entries/${base}` : `/texts/${base}`;
}

function resource(row: Row) {
    const subject = `${id(row)}/${row.subject}`;
    return {
        type: "flags",
        id: row.id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            subject: row.subject,
            code: row.code,
            stage: row.stage,
            severity: row.severity,
            state: row.state,
            detail: row.detail ?? null,
            resolutions: row.resolutions,
            title: row.Entry.title,
            textNumber: row.Entry.textNumber,
            detectedAt: row.detectedAt,
            raisedAt: row.raisedAt,
            resolvedAt: row.resolvedAt,
            dismissedAt: row.dismissedAt,
            dismissedBy: row.dismissedBy,
            dismissalNote: row.dismissalNote,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        relationships: {
            entry: { data: { type: "entries", id: id(row) }, links: { related: `/entries/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}` } },
            // The text a `text` flag can still wait for: null until core has located or extracted it.
            text: row.Entry.Text
                ? { data: { type: "texts", id: id(row) }, links: { related: `/texts/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}` }, meta: { state: row.Entry.Text.state } }
                : { data: null },
            issue: {
                data: { type: "issues", id: `${row.language}/${row.number}` },
                links: { related: `/issues/${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}` },
            },
        },
        links: { self: `/flags/${row.id}`, subject: subjectPath(row) },
    };
}

// GET /flags
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`);

        const filter = group(request.query, "filter", ["language", "issue", "subject", "state", "severity", "code"]);
        const page = group(request.query, "page", ["number", "size"]);
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES;
        const subjects = filter.subject ? list("filter[subject]", filter.subject, SUBJECTS) : [];
        const states = filter.state ? list("filter[state]", filter.state, STATES) : [];
        const severities = filter.severity ? list("filter[severity]", filter.severity, SEVERITIES) : [];
        const flags = filter.code ? list("filter[code]", filter.code, CODES) : [];
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);

        const where: Prisma.FlagWhereInput = { language: { in: languages } };
        if (filter.issue) where.number = filter.issue;
        if (subjects.length > 0) where.subject = { in: subjects };
        if (states.length > 0) where.state = { in: states };
        if (severities.length > 0) where.severity = { in: severities };
        if (flags.length > 0) where.code = { in: flags };

        const orderBy = sorting(request.query, SORTS, "-raised").flatMap(([field, direction]): Prisma.FlagOrderByWithRelationInput[] => {
            if (field === "raised") return [{ raisedAt: direction }];
            if (field === "detected") return [{ detectedAt: direction }];
            if (field === "resolved") return [{ resolvedAt: { sort: direction, nulls: "last" } }];
            if (field === "code") return [{ code: direction }];
            if (field === "issue") return [{ number: direction }, { position: direction }];
            return [{ position: direction }];
        });

        const [rows, total] = await Promise.all([
            database.flag.findMany({ where, orderBy, skip: (number - 1) * size, take: size, include }),
            database.flag.count({ where }),
        ]);

        send(response, { ...paging("/flags", request.query, number, size, total), data: rows.map(resource) });
    }),
);

// GET /flags/rules: core's rules table as it stands (services/flags/rules.ts), the reference behind
// every code, severity and stage a flag carries. Small and static, so no paging.
router.get("/rules", (_request, response) => {
    send(response, {
        data: RULES.map((rule) => ({
            type: "rules",
            id: rule.code,
            attributes: { subject: rule.subject, stage: rule.stage, severity: rule.severity, meaning: rule.meaning },
        })),
    });
});

// POST /flags/:id/decisions: a person's word on a flag, taken as an order for core's review stage,
// which applies the oldest decisions first and is the sole writer of a flag's state (dismissing a
// flag keeps it human-hidden through later runs; reopening out-ranks a stage's resolution).
router.post(
    "/:id/decisions",
    handler(async (request, response) => {
        const id = (request.params as Record<string, string>).id!;
        const body = (request.body ?? {}) as { action?: unknown; note?: unknown; by?: unknown };
        if (body.action !== "dismiss" && body.action !== "reopen") {
            throw badParameter("action", 'A decision\'s action is "dismiss" or "reopen".');
        }
        const action = body.action;
        const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : null;
        const by = typeof body.by === "string" && body.by.trim() ? body.by.trim() : null;
        const flag = await database.flag.findUnique({ where: { id }, select: { language: true, number: true, position: true, subject: true, code: true } });
        if (!flag) throw new ApiError(404, "Not found", `No flag "${id}"; decisions take a flag's id as /flags lists it.`);

        const row = await database.flagDecision.create({ data: { ...flag, action, note, by } });
        response.status(201).json({
            data: {
                type: "decisions",
                id: row.id,
                attributes: { action: row.action, note: row.note, by: row.by, createdAt: row.createdAt },
                relationships: {
                    flag: {
                        data: { type: "flags", id },
                        links: { related: `/flags/${id}` },
                    },
                },
                links: { self: `/flags/${id}/decisions/${row.id}` },
            },
        });
    }),
);

// GET /flags/:id: one flag as the queue shows it, for following a subject's link.
router.get(
    "/:id",
    handler(async (request, response) => {
        const id = (request.params as Record<string, string>).id!;
        const row = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)
            ? await database.flag.findUnique({ where: { id }, include })
            : null;
        if (!row) throw new ApiError(404, "Not found", `No flag "${id}"; flags are listed with their ids at /flags.`);
        send(response, { data: resource(row), links: { self: `/flags/${id}` } });
    }),
);

export default router;
