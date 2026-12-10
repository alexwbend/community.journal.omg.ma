// The categorization enricher: each index entry classified once, by SubQ Snap, and cached.
//
// Entry rows carry the index's reading of a published text (title, type, section, issuer...).
// This stage asks Snap a fixed set of questions about each distinct entry text: its kind in the
// index's own vocabulary (services/index/types.ts), its section, its issuer's kind, how
// significant it is, and which subject areas it concerns (one noul per area: multi-label, each
// with a probability, so a text spanning two areas keeps both). The answers go to
// EntryCategory, keyed by a hash of the entry's normalized text, and Entry.categoryKey points
// at its row: the same text in a thousand issues is decided once. The question set is
// versioned (VERSION): a changed set writes rows of the new version beside the old, never over
// them, so nothing cached is ever rebuilt.
//
// The model is the `categorize` lane (services/models/lanes.ts), called through the same cache
// and credit machinery as every paid call: the decision API rides the subquadratic provider,
// whose prompt here is the JSON of state and questions and whose answer is the JSON of answers
// (services/models/subquadratic.ts, docs.subq.ai: Decisions API).
//
// Picks entries without a category, newest issues first, a batch at a time. An entry whose
// decision fails is logged and left for the next run (never retried inside one).
//
//   bun --env-file=secrets/pipeline.development.env enrichers/categorize.ts
import { createHash } from "node:crypto"
import db from "../services/database"
import models, { ModelError } from "../services/models"
import { Stop, runStage } from "../services/stage"
import { TYPES } from "../services/index/types"

const BATCH = Number(process.env.CATEGORIZE_BATCH ?? 200)
const CONCURRENCY = Number(process.env.CATEGORIZE_CONCURRENCY ?? 4)
// The question set's version: bump it when a question is added or reworded (old rows stay valid
// for the questions they answered).
const VERSION = 1

// The subject areas. Fixed and versioned: a steering parameter must mean the same thing across
// runs, so the list changes only with VERSION. Multi-label (a noul each), "autre" last.
export const AREAS = [
    "constitution et institutions",
    "organisation administrative",
    "fonction publique",
    "justice et procédure",
    "droit pénal",
    "droit civil",
    "famille et personnes",
    "commerce et sociétés",
    "propriété et sûretés",
    "travail et emploi",
    "sécurité sociale",
    "fiscalité",
    "finances publiques et budget",
    "banque et assurance",
    "économie et concurrence",
    "investissement et affaires",
    "agriculture et pêche",
    "eau et forêts",
    "environnement",
    "énergie et mines",
    "industrie et artisanat",
    "transports",
    "urbanisme et construction",
    "santé",
    "éducation et recherche",
    "culture et information",
    "défense et armée",
    "sécurité publique",
    "étrangers et nationalité",
    "relations internationales",
    "commerce extérieur",
    "télécommunications et numérique",
    "presse et médias",
    "marchés publics",
    "collectivités territoriales",
    "sport et jeunesse",
    "tourisme",
    "autre",
] as const

export const ISSUERS = ["ministère", "parlement", "gouvernement", "roi", "cour et justice", "autorité de régulation", "administration territoriale", "autre"] as const

// The entry fields a decision reads, and the ones the cache key is made of. The key leaves out
// dates and page numbers on purpose: a reprinted text is the same text.
export interface Classified {
    language: string
    number: string
    position: number
    section: string | null
    type: string
    issuer: string | null
    textNumber: string | null
    date: Date | null
    hijriDate: string | null
    title: string | null
    pageNote: string | null
}

const normalize = (part: string | null | undefined): string => (part ?? "").normalize("NFC").replace(/\s+/g, " ").trim()

export function keyOf(entry: Pick<Classified, "section" | "type" | "issuer" | "title">): string {
    const fields = [entry.title, entry.type, entry.issuer, entry.section].map(normalize)
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

const slug = (label: string): string => normalize(label).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "_")

export function stateOf(entry: Classified): Record<string, unknown> {
    return {
        title: entry.title,
        type: entry.type,
        section: entry.section,
        issuer: entry.issuer,
        text_number: entry.textNumber,
        date: entry.date ? entry.date.toISOString().slice(0, 10) : null,
        hijri_date: entry.hijriDate,
        page_note: entry.pageNote,
        edition: entry.language,
    }
}

// The fixed question set. One call answers all of it: Snap takes hundreds of questions about
// the same state. Choice criteria are an object of option → description (null when none), a
// score's an ordered array of levels (docs.subq.ai: Decisions API).
export function questions(): Record<string, unknown> {
    return {
        kind: {
            type: "choice",
            instructions: "Which kind of text does this index entry announce?",
            criteria: Object.fromEntries(TYPES.map((type) => [type, null])),
        },
        section: {
            type: "choice",
            instructions: "Which section of the issue does it belong to?",
            criteria: { general: null, special: null },
        },
        issuer: {
            type: "choice",
            instructions: "What kind of body issued it?",
            criteria: Object.fromEntries(ISSUERS.map((issuer) => [issuer, null])),
        },
        significance: {
            type: "score",
            instructions: "How significant is this text to a reader of the Bulletin officiel?",
            criteria: [
                "routine: a formality, an erratum or a notice",
                "minor: a narrow administrative measure",
                "substantive: a real rule or decision of limited scope",
                "major: a general rule, a whole sector or institution",
                "landmark: a constitutional, organic or founding text",
            ],
        },
        ...Object.fromEntries(
            AREAS.map((area) => [
                `area_${slug(area)}`,
                { type: "noul", instructions: `Does this text concern ${area}?` },
            ]),
        ),
    }
}

const pool = async <T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> => {
    let cursor = 0
    await Promise.all(
        Array.from({ length: Math.min(size, items.length) }, async () => {
            for (;;) {
                const at = cursor++
                if (at >= items.length) return
                await work(items[at]!)
            }
        }),
    )
}

// Keys this run already spent an attempt on and failed: left for the next run, so a drain never
// spins on them.
const failed = new Set<string>()

async function batch(): Promise<number> {
    const started = Date.now()
    const entries = (await db.entry.findMany({
        where: { categoryKey: null },
        orderBy: [{ Issue: { priority: "desc" } }, { Issue: { date: "desc" } }, { language: "asc" }, { number: "asc" }, { position: "asc" }],
        take: BATCH,
        select: {
            language: true,
            number: true,
            position: true,
            section: true,
            type: true,
            issuer: true,
            textNumber: true,
            date: true,
            hijriDate: true,
            title: true,
            pageNote: true,
        },
    })) as Classified[]
    if (!entries.length) return 0

    const byKey = new Map<string, Classified[]>()
    for (const entry of entries) {
        const key = keyOf(entry)
        if (failed.has(key)) continue
        byKey.set(key, [...(byKey.get(key) ?? []), entry])
    }
    if (!byKey.size) return 0

    // Rows an earlier run already decided (a partial write leaves the entry unlinked): link
    // them without paying again.
    const known = new Set(
        (await db.entryCategory.findMany({ where: { key: { in: [...byKey.keys()] } }, select: { key: true } })).map((row) => row.key),
    )
    for (const [key, rows] of byKey) {
        if (!known.has(key)) continue
        for (const row of rows) await link(row, key)
    }

    const missing = [...byKey.entries()].filter(([key]) => !known.has(key))
    let decided = 0
    if (missing.length) {
        const choice = await models.resolve("categorize")
        if (!choice.model) throw new Stop(choice.reason ?? "no model for the categorize lane")
        const asked = questions()
        await pool(missing, CONCURRENCY, async ([key, rows]) => {
            const entry = rows[0]!
            try {
                const answer = await models.call({
                    purpose: "categorize",
                    subject: key,
                    model: choice.model!,
                    prompt: JSON.stringify({ state: stateOf(entry), questions: asked }),
                    maxTokens: 1,
                })
                await db.entryCategory.create({
                    data: { key, title: entry.title, answers: JSON.parse(answer.text), model: choice.model!, version: VERSION },
                })
                for (const row of rows) await link(row, key)
                decided++
            } catch (error) {
                if (!(error instanceof ModelError)) throw error
                failed.add(key)
                console.log(`categorize: ${entry.language}/${entry.number}#${entry.position}: ${error.message}; left for the next run`)
            }
        })
    }
    console.log(
        `categorize: batch: ${entries.length} entr(ies), ${byKey.size} distinct, ${known.size} cached, ${decided} decided, ${failed.size} failed; ${Date.now() - started} ms`,
    )
    return entries.length
}

function link(entry: Classified, key: string): Promise<unknown> {
    return db.entry.update({
        where: { language_number_position: { language: entry.language, number: entry.number, position: entry.position } },
        data: { categoryKey: key },
    })
}

if (import.meta.main) {
    await runStage("CATEGORIZE", batch)
    await db.$disconnect()
}
