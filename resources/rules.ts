import express from "express"
import database from "../services/database"
import { Prisma } from "../services/database/client/client"
// The editions are defined by core, which acquires the issues and extracts their texts.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions"
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi"

// A corpus of rule readings, as JSON:API 1.1, described by /openapi.yaml. Each resource is a
// LegalRuleML companion: one act's interpretation — obligations, permissions, prohibitions,
// constitutive rules — the mechanical gate's verdict riding with it (schema validity, grounding
// in the act's own provisions, the deontic confinement), and the counts of what it states. The
// document itself is served as `application/legalruleml+xml` at `/akns/…/rules`, the very route
// the relationship links to: here are the numbers a corpus reads at a glance.
const router = express.Router()

const SORTS = ["issue", "position"] as const

// What the act's text says of the companion (its line of the index), repeated so a list reads
// on its own; the act's relation faces (Act, Text) come along.
const summary = {
    language: true,
    number: true,
    position: true,
    valid: true,
    schemaError: true,
    grounded: true,
    confined: true,
    obligations: true,
    permissions: true,
    prohibitions: true,
    rules: true,
    source: true,
    createdAt: true,
    updatedAt: true,
    Act: { include: { Text: { select: { Entry: { select: { type: true, textNumber: true, date: true, title: true } }, Issue: { select: { date: true } } } } } },
} as const

type Row = Prisma.RuleDocumentGetPayload<{ include: typeof summary["Act"] extends never ? never : { Act: { include: { Text: { select: { Entry: true; Issue: true } } } } } }>

function suffix(row: { language: string; number: string; position: number }): string {
    return `${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`
}

function resource(row: Row) {
    const id = `${row.language}/${row.number}/${row.position}`
    const entry = row.Act.Text.Entry
    return {
        type: "rules",
        id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            valid: row.valid,
            schemaError: row.schemaError,
            grounded: row.grounded,
            confined: row.confined,
            // The heart first: what the companion states, then what it leads through.
            obligations: row.obligations,
            permissions: row.permissions,
            prohibitions: row.prohibitions,
            documents: row.rules,
            source: row.source,
            type: entry.type,
            textNumber: entry.textNumber,
            date: entry.date ? entry.date.toISOString().slice(0, 10) : null,
            title: entry.title,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        relationships: {
            act: { data: { type: "akns", id }, links: { related: `/akns/${suffix(row)}` } },
        },
        links: { self: `/rules/${suffix(row)}`, xml: `/akns/${suffix(row)}/rules` },
    }
}

function boolean(parameter: string, value: string | undefined): boolean | undefined {
    if (value === undefined) return undefined
    if (value !== "true" && value !== "false") throw badParameter(parameter, `${parameter} is true or false.`)
    return value === "true"
}

// GET /rules
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name))
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`)

        const filter = group(request.query, "filter", ["language", "issue", "source", "valid", "grounded", "confined", "type", "title", "textNumber"])
        const page = group(request.query, "page", ["number", "size"])
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES
        const valid = boolean("filter[valid]", filter.valid)
        const grounded = boolean("filter[grounded]", filter.grounded)
        const confined = boolean("filter[confined]", filter.confined)
        const number = integer("page[number]", page.number, 1)
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE)

        const where: Prisma.RuleDocumentWhereInput = { language: { in: languages } }
        if (filter.issue) where.number = filter.issue
        if (filter.source) where.source = filter.source
        if (valid !== undefined) where.valid = valid
        if (grounded !== undefined) where.grounded = grounded
        if (confined !== undefined) where.confined = confined
        const about: Prisma.TextWhereInput = {}
        const entry: Prisma.EntryWhereInput = {}
        if (filter.type !== undefined) entry.type = { in: filter.type.split(",").map((type) => type.trim()) }
        if (filter.title) entry.title = { contains: filter.title, mode: "insensitive" }
        if (filter.textNumber) entry.textNumber = { contains: filter.textNumber }
        if (Object.keys(entry).length > 0) about.Entry = entry
        if (Object.keys(about).length > 0) where.Act = { Text: about }

        const orderBy = sorting(request.query, SORTS, "-issue,position").flatMap(
            ([field, direction]): Prisma.RuleDocumentOrderByWithRelationInput[] =>
                field === "issue"
                    ? [{ Act: { Text: { Issue: { date: direction } } } }, { number: direction }]
                    : [{ position: direction }],
        )

        const [rows, total] = await Promise.all([
            database.ruleDocument.findMany({ where, orderBy, skip: (number - 1) * size, take: size, include: summary }),
            database.ruleDocument.count({ where }),
        ])

        send(response, { ...paging("/rules", request.query, number, size, total), data: rows.map((row) => resource(row as unknown as Row)) })
    }),
)

// The companion an id names, with its reading's numbers.
router.get(
    "/:language/:number/:position",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`)
        const row = /^\d+$/.test(position!)
            ? await database.ruleDocument.findUnique({
                  where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
                  include: summary,
              })
            : null
        if (!row) throw new ApiError(404, "Not found", `No rules companion ${position} in issue ${number} of the ${language} edition.`)
        const document = resource(row as unknown as Row)
        send(response, { data: document, links: { self: document.links.self } })
    }),
)

export default router
