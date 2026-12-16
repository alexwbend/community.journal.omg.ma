// The notebooks: temporary labs and inspection surfaces of the backoffice, each a
// read-only view over something worth seeing as it is. The first one exposes the
// Snap index cache (EntryCategory): one row per distinct index-entry text, with the
// decision model's answers kept, so the same text in a thousand issues is decided
// once - and its reuse is visible here (how many entries stand on one row).
// Plain JSON like resources/bench.ts: an operators' document, not corpus data.
import express from "express"
import database from "../services/database"
import { ApiError, handler } from "./jsonapi"

const router = express.Router()

// Cached decisions are read newest first, and a page is bounded so the answers
// blobs never all travel at once.
router.get(
    "/snap-cache",
    handler(async (request, response) => {
        const page = Math.max(1, Number(request.query["page[number]"] ?? 1) || 1)
        const size = Math.min(200, Math.max(1, Number(request.query["page[size]"] ?? 50) || 50))
        const q = typeof request.query["filter[q]"] === "string" ? request.query["filter[q]"] : ""
        const where = q ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { key: { contains: q } }] } : {}
        const [rows, total] = await Promise.all([
            database.entryCategory.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * size,
                take: size,
                select: {
                    key: true,
                    title: true,
                    model: true,
                    version: true,
                    createdAt: true,
                    _count: { select: { Entries: true } },
                },
            }),
            database.entryCategory.count({ where }),
        ])
        response.json({
            rows: rows.map((row) => ({ ...row, entries: row._count.Entries })),
            page: { number: page, size, total },
        })
    }),
)

// One cached decision as kept: the answers object the decision model returned, and
// the first entries that stand on it (the cache's reuse, by name).
router.get(
    "/snap-cache/:key",
    handler(async (request, response) => {
        const key = String(request.params.key)
        const row = await database.entryCategory.findUnique({
            where: { key },
            select: {
                key: true,
                title: true,
                answers: true,
                model: true,
                version: true,
                createdAt: true,
                Entries: {
                    take: 25,
                    orderBy: [{ language: "asc" }, { number: "desc" }, { position: "asc" }],
                    select: { language: true, number: true, position: true, type: true, title: true, date: true },
                },
            },
        })
        if (!row) throw new ApiError(404, "Not found", `No cached decision "${key}".`)
        response.json(row)
    }),
)

export default router
