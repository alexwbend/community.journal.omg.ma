import express from "express"
import database from "../services/database"
import { Prisma } from "../services/database/client/client"
// The editions are defined by core, which acquires the issues and extracts their texts.
import { isLanguage, LANGUAGES, type Language } from "../core/sources/sgg.gov.ma/editions"
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, list, paging, send, sorting } from "./jsonapi"

// The citation graph of the corpus, as JSON:API 1.1, described by /openapi.yaml. Each ref is one
// edge: a stored act's <ref> element, the work it cites (the AKN naming convention: /akn/ma/act/
// {name}/[{date}/]{number}), and — when the cited work resolved against the corpus' own acts —
// the act the edge walks to. Filled by the free refs pass (enrichers/refs): recompute and compare
// per act, so re-runs write nothing; a row is the pass' own, never another source's.
const router = express.Router()

// The citing act, then the cited target first, then where the citation sits in the document.
const SORTS = ["act", "target", "position"] as const

const summary = {
    id: true,
    language: true,
    number: true,
    position: true,
    href: true,
    eId: true,
    term: true,
    targetDoctype: true,
    targetNumber: true,
    targetDate: true,
    resolvedLanguage: true,
    resolvedNumber: true,
    resolvedPosition: true,
    createdAt: true,
} as const

type Row = Prisma.RefGetPayload<{ select: typeof summary }>

function suffix(row: { language: string; number: string; position: number }) {
    return `${encodeURIComponent(row.language)}/${encodeURIComponent(row.number)}/${row.position}`
}

// The ref as its resource: the edge (`/refs`), its citing act, and the act it resolves to — an
// unresolved edge names its work and carries no target relationship.
function resource(row: Row) {
    const act = `${row.language}/${row.number}/${row.position}`
    const resolved = row.resolvedLanguage !== null && row.resolvedNumber !== null && row.resolvedPosition !== null
    const target = resolved ? `${row.resolvedLanguage}/${row.resolvedNumber}/${row.resolvedPosition}` : null
    return {
        type: "refs",
        id: row.id,
        attributes: {
            language: row.language,
            issue: row.number,
            position: row.position,
            href: row.href,
            eId: row.eId,
            term: row.term,
            targetDoctype: row.targetDoctype,
            targetNumber: row.targetNumber,
            targetDate: row.targetDate,
            resolved,
            createdAt: row.createdAt,
        },
        relationships: {
            act: { data: { type: "akns", id: act }, links: { related: `/akns/${suffix(row)}` } },
            ...(target && {
                target: {
                    data: { type: "akns", id: target },
                    links: { related: `/akns/${encodeURIComponent(row.resolvedLanguage!)}/${encodeURIComponent(row.resolvedNumber!)}/${row.resolvedPosition}` },
                },
            }),
        },
        links: { self: `/refs/${row.id}` },
    }
}

// `ar/2315/14` — one act of the corpus, as the resource ids spell it. Every composite filter here
// takes this form; a bad one is a filter error like any other.
function actParameter(parameter: string, value: string | undefined): { language: string; number: string; position: number } | undefined {
    if (value === undefined) return undefined
    const parts = value.split("/")
    if (parts.length !== 3 || !LANGUAGES.includes(parts[0] as Language) || !/^\d+$/.test(parts[2]!))
        throw badParameter(parameter, `${parameter} is an act id, e.g. ar/2315/14.`)
    return { language: parts[0]!, number: parts[1]!, position: Number(parts[2]) }
}

function boolean(parameter: string, value: string | undefined): boolean | undefined {
    if (value === undefined) return undefined
    if (value !== "true" && value !== "false") throw badParameter(parameter, `${parameter} is true or false.`)
    return value === "true"
}

// GET /refs
router.get(
    "/",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name))
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[...], page[...] or sort.`)

        const filter = group(request.query, "filter", ["act", "cited", "work", "language", "issue", "resolved"])
        const page = group(request.query, "page", ["number", "size"])
        const languages = filter.language ? list("filter[language]", filter.language, LANGUAGES) : LANGUAGES
        const act = actParameter("filter[act]", filter.act)
        const cited = actParameter("filter[cited]", filter.cited)
        const resolved = boolean("filter[resolved]", filter.resolved)
        const number = integer("page[number]", page.number, 1)
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE)

        const where: Prisma.RefWhereInput = { language: { in: languages } }
        if (act) Object.assign(where, act)
        if (filter.issue) where.number = filter.issue
        if (cited) {
            where.resolvedLanguage = cited.language
            where.resolvedNumber = cited.number
            where.resolvedPosition = cited.position
        } else if (resolved !== undefined) {
            where.resolvedLanguage = resolved ? { not: null } : null
        }
        // A work by name: {doctype}/{number-with-dashes}, as the naming convention spells it.
        if (filter.work) {
            const parts = filter.work.split("/")
            if (parts.length !== 2) throw badParameter("filter[work]", `filter[work] is a work, e.g. loi/9-88.`)
            where.targetDoctype = parts[0]!
            where.targetNumber = parts[1]!
        }

        const orderBy = sorting(request.query, SORTS, "-act,position").flatMap(
            ([field, direction]): Prisma.RefOrderByWithRelationInput[] => {
                // `act` orders by the citing issue; `target` by the cited work's name.
                if (field === "act") return [{ Text: { Issue: { date: direction } } }, { number: direction }, { position: direction }]
                if (field === "target") return [{ targetDoctype: { sort: direction, nulls: "last" } }, { targetNumber: { sort: direction, nulls: "last" } }]
                return [{ position: direction }, { createdAt: direction }]
            },
        )

        const [rows, total] = await Promise.all([
            database.ref.findMany({ where, orderBy, skip: (number - 1) * size, take: size, select: summary }),
            database.ref.count({ where }),
        ])

        send(response, { ...paging("/refs", request.query, number, size, total), data: rows.map((row) => resource(row)) })
    }),
)

// GET /refs/:language/:number/:position: the edges of one act — the answer its cites and citedBy
// relationships link to (the act's own references in document order, the cited-ones at its id).
router.get(
    "/:language/:number/:position",
    handler(async (request, response) => {
        const { language, number, position } = request.params as Record<string, string>
        if (!isLanguage(language)) throw new ApiError(404, "Not found", `No edition "${language}"; expected one of: ${LANGUAGES.join(", ")}.`)
        // The act is the text's triple; Text is the source row (the registry and the lake address
        // the same one). Its edges are read directly, in insertion order preserved as document
        // order: the pass writes an act's edges in the order its document carries them.
        const act = /^\d+$/.test(position!)
            ? await database.text.findUnique({
                  where: { language_number_position: { language: language as Language, number: number!, position: Number(position) } },
                  select: { language: true },
              })
            : null
        if (!act) throw new ApiError(404, "Not found", `No act ${position} in issue ${number} of the ${language} edition.`)
        const rows = await database.ref.findMany({
            where: { language: language as Language, number: number!, position: Number(position) },
            orderBy: [{ createdAt: "asc" }],
            select: summary,
        })
        send(response, { data: rows.map((row) => resource(row)) })
    }),
)

export default router
