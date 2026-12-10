// Steering: an operator's priority over the pipeline's queues, from the backoffice. A filter
// over the corpus (date range, edition, index source, and the index entries' section, type,
// issuer, significance and subject areas) previews how much it targets, and applying it writes
// Issue.priority (the issue-level queues) or Text.priority (the akn and rules queues) - the
// enrichers order by them first (core/enrichers, schema.prisma).
//
// Deliberately not JSON:API: this is an operator action over an aggregate, not a resource
// collection - the preview is numbers and a sample, the apply a count. Plain JSON, as /pipeline.
//
//   GET  /steering/preview?dateFrom=…&language=ar&type=décret&area=eau et forêts
//   POST /steering        { …the same filters, priority: 5, scope: "issue" | "text" }
//   GET  /steering/prioritized
//
// The entries' classification is EntryCategory's answers (core/enrichers/categorize.ts): a
// choice's answer is under .choice, a score's under .score, a noul's under .noul.
import express from "express";
import database from "../services/database";
import { LANGUAGES, isLanguage } from "../core/sources/sgg.gov.ma/editions";
import { AREAS, areaName } from "../core/services/index/areas";
import { TYPES } from "../core/services/index/types";
import { badParameter, handler } from "./jsonapi";

const router = express.Router();

// A priority is a small integer; 0 puts a row back in the ordinary corpus.
const MAX_PRIORITY = 100;

interface Filters {
    dateFrom?: Date;
    dateTo?: Date;
    languages: string[];
    sources: string[]; // Issue.indexSource: who read the index ("text", "digits.solutions", a model)
    sections: string[]; // Entry.section
    types: string[]; // Entry.type
    issuers: string[]; // Entry.issuer
    significance?: number; // EntryCategory's significance score, at least this
    areas: string[]; // area question names ("area_eau_et_forets")
    areaMin: number; // a noul's probability, at least this
}

const many = (value: unknown): string[] =>
    (typeof value === "string" ? value : "").split(",").map((part) => part.trim()).filter(Boolean);

function date(name: string, value: unknown): Date | undefined {
    if (value === undefined || value === "") return undefined;
    if (typeof value !== "string") throw badParameter(name, `${name} is an ISO date.`);
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw badParameter(name, `${name} is an ISO date, not "${value}".`);
    return parsed;
}

function number(name: string, value: unknown, min: number, max: number): number | undefined {
    if (value === undefined || value === "") return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw badParameter(name, `${name} is a number from ${min} to ${max}.`);
    return parsed;
}

// The filters of a query or a body, every value checked against the vocabulary it names.
function filters(raw: Record<string, unknown>): Filters {
    const languages = many(raw.language);
    for (const language of languages)
        if (!isLanguage(language)) throw badParameter("language", `Unknown edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`);
    const types = many(raw.type);
    for (const type of types)
        if (!(TYPES as readonly string[]).includes(type)) throw badParameter("type", `Unknown type "${type}"; expected one of: ${TYPES.join(", ")}.`);
    const areas = many(raw.area).map((area) => {
        if (!(AREAS as readonly string[]).includes(area)) throw badParameter("area", `Unknown area "${area}"; expected one of: ${AREAS.join(", ")}.`);
        return areaName(area);
    });
    return {
        dateFrom: date("dateFrom", raw.dateFrom),
        dateTo: date("dateTo", raw.dateTo),
        languages,
        sources: many(raw.source),
        sections: many(raw.section),
        types,
        issuers: many(raw.issuer),
        significance: number("significance", raw.significance, 0, 4),
        areas,
        areaMin: number("areaMin", raw.areaMin, 0, 1) ?? 0.5,
    };
}

// The WHERE over Issue (kind "issue") or over Text joined to its Issue (kind "text"), with the
// entry filters as one EXISTS: an issue matches when one entry matches every entry filter.
// Values are always bound, never spliced into the SQL.
function where(f: Filters, kind: "issue" | "text"): { sql: string; values: unknown[] } {
    const values: unknown[] = [];
    const p = (value: unknown): string => {
        values.push(value);
        return `$${values.length}`;
    };
    // Every list is bound value by value (IN (…)): no array serialization to depend on.
    const anyOf = (column: string, list: string[]): string => `${column} IN (${list.map((value) => p(value)).join(", ")})`;
    const conditions: string[] = [];
    if (f.dateFrom) conditions.push(`i.date >= ${p(f.dateFrom)}`);
    if (f.dateTo) conditions.push(`i.date <= ${p(f.dateTo)}`);
    if (f.languages.length) conditions.push(anyOf(`i.language`, f.languages));
    if (f.sources.length) conditions.push(anyOf(`i."indexSource"`, f.sources));

    const entry: string[] = [];
    if (f.sections.length) entry.push(anyOf(`e.section`, f.sections));
    if (f.types.length) entry.push(anyOf(`e.type`, f.types));
    if (f.issuers.length) entry.push(anyOf(`e.issuer`, f.issuers));
    if (f.significance !== undefined) entry.push(`(c.answers->'significance'->>'score')::float >= ${p(f.significance)}`);
    if (f.areas.length)
        entry.push(`(${f.areas.map((area) => `(c.answers->${p(area)}->>'noul')::float >= ${p(f.areaMin)}`).join(" OR ")})`);
    if (entry.length) {
        // A text is matched by its own entry; an issue by any of its entries.
        const position = kind === "text" ? " AND e.position = t.position" : "";
        conditions.push(
            `EXISTS (SELECT 1 FROM "Entry" e LEFT JOIN "EntryCategory" c ON c.key = e."categoryKey"` +
                ` WHERE e.language = i.language AND e.number = i.number${position} AND ${entry.join(" AND ")})`,
        );
    }
    return { sql: conditions.length ? conditions.join(" AND ") : "TRUE", values };
}

const ISSUE_FROM = `FROM "Issue" i`;
const TEXT_FROM = `FROM "Text" t JOIN "Issue" i ON i.language = t.language AND i.number = t.number`;

// GET /steering/preview: what the filters target, before anything is written.
router.get(
    "/preview",
    handler(async (request, response) => {
        const f = filters(request.query as Record<string, unknown>);
        const issues = where(f, "issue");
        const texts = where(f, "text");
        const [issueCount] = await database.$queryRawUnsafe<
            { issues: number; prioritized: number; from: Date | null; to: Date | null }[]
        >(
            `SELECT count(*)::int AS issues, count(*) FILTER (WHERE i.priority > 0)::int AS prioritized,
                    min(i.date) AS "from", max(i.date) AS "to" ${ISSUE_FROM} WHERE ${issues.sql}`,
            ...issues.values,
        );
        const [textCount] = await database.$queryRawUnsafe<{ texts: number; prioritized: number }[]>(
            `SELECT count(*)::int AS texts, count(*) FILTER (WHERE t.priority > 0)::int AS prioritized ${TEXT_FROM} WHERE ${texts.sql}`,
            ...texts.values,
        );
        const sample = await database.$queryRawUnsafe<{ language: string; number: string; date: Date; priority: number }[]>(
            `SELECT i.language, i.number, i.date, i.priority ${ISSUE_FROM} WHERE ${issues.sql} ORDER BY i.date DESC LIMIT 10`,
            ...issues.values,
        );
        response.json({
            issues: issueCount,
            texts: textCount,
            sample,
        });
    }),
);

// POST /steering: the filters' priority, written on issues (Issue.priority, the issue-level
// queues) or on texts (Text.priority, akn and rules). 0 clears it.
router.post(
    "/",
    handler(async (request, response) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const f = filters(body);
        const priority = number("priority", body.priority, 0, MAX_PRIORITY);
        if (priority === undefined) throw badParameter("priority", `priority is a number from 0 to ${MAX_PRIORITY}.`);
        const scope = body.scope ?? "issue";
        if (scope !== "issue" && scope !== "text") throw badParameter("scope", 'scope is "issue" or "text".');

        if (scope === "issue") {
            const target = where(f, "issue");
            const changed = await database.$executeRawUnsafe(
                `UPDATE "Issue" i SET priority = $${target.values.length + 1} WHERE ${target.sql}`,
                ...target.values,
                priority,
            );
            response.json({ scope, priority, issues: changed });
            return;
        }
        const target = where(f, "text");
        const changed = await database.$executeRawUnsafe(
            `UPDATE "Text" t SET priority = $${target.values.length + 1} FROM "Issue" i` +
                ` WHERE i.language = t.language AND i.number = t.number AND ${target.sql}`,
            ...target.values,
            priority,
        );
        response.json({ scope, priority, texts: changed });
    }),
);

// GET /steering/prioritized: what stands above the ordinary corpus now, issues with the texts
// prioritized under them - the page's list to clear from.
router.get(
    "/prioritized",
    handler(async (_request, response) => {
        const rows = await database.$queryRawUnsafe<
            { language: string; number: string; date: Date; priority: number; texts: number }[]
        >(
            `SELECT i.language, i.number, i.date, i.priority,
                    (SELECT count(*)::int FROM "Text" t
                     WHERE t.language = i.language AND t.number = i.number AND t.priority > 0) AS texts
             ${ISSUE_FROM}
             WHERE i.priority > 0
                OR EXISTS (SELECT 1 FROM "Text" t WHERE t.language = i.language AND t.number = i.number AND t.priority > 0)
             ORDER BY i.priority DESC, i.date DESC LIMIT 200`,
        );
        response.json({ issues: rows });
    }),
);

export default router;
