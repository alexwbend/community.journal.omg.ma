// Source: the bills sgg.gov.ma tracks on its two listing pages — the legislation pipeline that
// carries texts before the Bulletin officiel — one pass, four listings:
//
//   GET /arabe/Legislation.aspx
//     its first tab: parliament — bills deposited at parliament
//     its second tab: government — text drafts distributed to the government's members, each row
//                    with the dates of the Government and Ministerial Councils that examined it
//     its fourth tab: impact — the bills the site publishes an impact study for
//   GET /arabe/travailgouvernemental.aspx
//     the Conseil de gouvernement table: council — one meeting's order of business per row. The
//     meeting statement each row carries in its third column is not acquired: see the Bill
//     model (services/database/schema.prisma) for what is in scope and what is not.
//
// The Bulletin officiel's own listing (index.ts) loads through an AjaxMethod; these two pages
// serve plain HTML instead — every row is in the document the GET returns, so the pass parses the
// markup of the four regions directly (fragments of both pages, as they served them, live next to
// this file as fixtures and are parsed by bills.test.ts). Unlike the AjaxMethod, the pages give
// the documents no ids, so a row's identity is the document's place: kind + path
// (legislation.ts).
//
// Each pass reads both listings whole and reconciles them with the stored bills, exactly as the
// issues' listing pass does — which is the source-progress mechanism this pipeline uses: nothing
// survives in memory, a restart re-reads the pages and the previously stored rows keep their
// state, and the archive pass asks R2, not memory, what is left to download:
//
//   new entry         created, with the hash of its listing entry
//   same hash         seen again: seenAt moves to this pass
//   different hash    flagged, never overwritten: `change` holds sgg.gov.ma's entry and
//                     `changedAt` when it was first seen, for the backoffice to review
//   not listed        left as is; its seenAt stays behind the latest pass
//
// Running the pass twice writes nothing the second time. The `sgg.gov.ma` DAG runs it daily,
// then archives the PDFs (bills-archive.ts), then reads their text layers (bills-reading.ts).
//
//   bun run sources/sgg.gov.ma/bills.ts
import { createHash } from "node:crypto"
import db from "../../services/database"
import { KINDS, SITE, place, type Kind } from "./legislation"

interface Page {
    name: string // the pass's own name of the listing page
    url: string
}

const PAGES: Page[] = [
    { name: "legislation", url: `${SITE}/arabe/Legislation.aspx` },
    { name: "work", url: `${SITE}/arabe/travailgouvernemental.aspx` },
]

// What the pass keeps of a listing entry. `path` (the identity) and `url` come from the page's
// link through place (legislation.ts); the dates are the ones the listing gives the row.
export interface Listed {
    kind: Kind
    path: string
    url: string
    title: string
    governmentCouncilAt: Date | null
    ministerialCouncilAt: Date | null
}

// ---- the markup of the pages ----

// DNN's markup quotes attributes with both quotes, and carries the href before or after other
// attributes; the row and cell patterns hold for both register tables.
const ANCHOR = /<a\s[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi
const ROW = /<tr\s+class="content-table-sgg[^"]*"[^>]*>([\s\S]*?)<\/tr>/g
const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g

// A region of a page, from one structural marker to the next: everything the passes read sits
// inside them. A missing marker means the page has been reshaped, which is not this pass's to
// guess around.
function region(html: string, from: string, to: string): string {
    const start = html.indexOf(from)
    if (start < 0) throw new Error(`serving changed: ${from} not found`)
    const end = html.indexOf(to, start)
    if (end < 0) throw new Error(`serving changed: ${to} not found`)
    return html.slice(start, end)
}

// The entities the two pages actually write, and only those. Numeric entities are code points.
function decode(text: string): string {
    text = text.replace(/&#(\d+);/g, (_, digits) => String.fromCodePoint(Number(digits)))
    for (const [pattern, replacement] of [
        [/&nbsp;/gi, "\u00a0"],
        [/&quot;/gi, '"'],
        [/&apos;|&#39;/gi, "'"],
        [/&lt;/gi, "<"],
        [/&gt;/gi, ">"],
        [/&amp;/gi, "&"],
    ] as [RegExp, string][])
        text = text.replace(pattern, replacement)
    return text
}

// A listing's text as text: tags out, entities decoded, whitespace collapsed.
function clean(text: string): string {
    return decode(text.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
}

// The PDF links of a region or cell: what the listings' documents are, plus each link's text (a
// title, for the listings whose title is the link and not the table row). DNN's /LinkClick.aspx
// redirects are documents too — their href carries no .pdf, the query is what names the file —
// written root-relative or absolute. A link the markup repeats (one title split over several
// anchors of one href) is one document.
function documents(markup: string): { path: string; url: string; text: string }[] {
    const found: { path: string; url: string; text: string }[] = []
    for (const match of markup.matchAll(ANCHOR)) {
        const href = decode(match[2]!)
        if (/\.(pdf|PDF)(\?|$)/.test(href) || /\/LinkClick\.aspx\?/.test(href)) {
            const { path, url } = place(href)
            if (!found.some((document) => document.path === path)) found.push({ path, url, text: match[3]! })
        }
    }
    return found
}

// A date of a register row, as the register writes it: dd.mm.yyyy, or none at all. The government
// register writes "___" where a text has not (yet) reached a ministerial council, and
// 01.01.0001 where its database held no date: both are null here, not dates.
const DATE = /^(\d{2})\.(\d{2})\.(\d{4})$/
function parseDate(text: string): Date | null {
    const match = DATE.exec(text)
    if (!match || match[3] === "0001") return null
    return new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
}

// The title the council register names its rows by: the order of business (جدول الأعمال) of the
// Conseil de gouvernement of the listed day. The page gives these documents no other title.
const COUNCIL_TITLE = "جدول أعمال مجلس الحكومة"

// ---- the four listings ----

// The Legislation page: its parliament tab (bills deposited at parliament), its government tab
// (the register of texts distributed to the government's members) and its impact tab (bills with
// a published impact study). The public-consultation tab between them is not acquired — see the
// Bill model — and the parser never enters it.
export function parseLegislation(html: string): Listed[] {
    const entries: Listed[] = []
    for (const { path, url, text } of documents(region(html, '<div id="Agg2634_1"', '<div id="Agg2634_2"'))) {
        entries.push({
            kind: "parliament",
            path,
            url,
            title: clean(text),
            governmentCouncilAt: null,
            ministerialCouncilAt: null,
        })
    }

    for (const row of region(html, '<div id="mvcContainer-3114"', "<!-- End_Module_3114 -->").matchAll(ROW)) {
        const cells = [...row[1]!.matchAll(CELL)].map((cell) => cell[1]!)
        if (cells.length < 3) continue // the header rows
        const title = clean(cells[0]!)
        const governmentCouncilAt = parseDate(clean(cells[1]!))
        const ministerialCouncilAt = parseDate(clean(cells[2]!))
        for (const { path, url } of documents(cells[0]!)) {
            entries.push({ kind: "government", path, url, title, governmentCouncilAt, ministerialCouncilAt })
        }
    }

    for (const { path, url, text } of documents(region(html, '<div id="Agg2634_4"', "<!-- End_Module_2634 -->"))) {
        entries.push({
            kind: "impact",
            path,
            url,
            title: clean(text),
            governmentCouncilAt: null,
            ministerialCouncilAt: null,
        })
    }
    return dedupe(entries)
}

// The governmental-work page: one row per Conseil de gouvernement meeting — the Council that
// examines bills before they reach parliament or the Bulletin officiel — each with the order of
// business of that day's meeting.
export function parseWork(html: string): Listed[] {
    const entries: Listed[] = []
    for (const row of region(html, '<div id="mvcContainer-3168"', "<!-- End_Module_3168 -->").matchAll(ROW)) {
        const cells = [...row[1]!.matchAll(CELL)].map((cell) => cell[1]!)
        if (cells.length < 3) continue // the header rows
        const day = clean(cells[0]!)
        const governmentCouncilAt = parseDate(day)
        for (const { path, url } of documents(cells[1]!)) {
            entries.push({
                kind: "council",
                path,
                url,
                title: governmentCouncilAt ? `${COUNCIL_TITLE} ${day}` : COUNCIL_TITLE,
                governmentCouncilAt,
                ministerialCouncilAt: null,
            })
        }
    }
    return dedupe(entries)
}

// A listing cannot hold the same document twice; where a page would (a title split over several
// anchors repeats a row's link), the first entry stays.
function dedupe(entries: Listed[]): Listed[] {
    const seen = new Set<string>()
    return entries.filter((entry) => {
        const id = entry.kind + "\u0000" + entry.path
        if (seen.has(id)) return false
        seen.add(id)
        return true
    })
}

// ---- the reconcile ----

function hash(entry: Listed): string {
    const fields = [
        entry.url,
        entry.title,
        entry.governmentCouncilAt?.toISOString() ?? null,
        entry.ministerialCouncilAt?.toISOString() ?? null,
    ]
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex")
}

const identity = (kind: Kind, path: string) => ({ kind_path: { kind, path } })

async function reconcile(page: Page, listings: Listed[]) {
    const listed = new Map<string, Listed>()
    for (const entry of listings) listed.set(entry.kind + "\u0000" + entry.path, entry)

    const stored = await db.bill.findMany({ select: { kind: true, path: true, hash: true, change: true } })
    const known = new Map(stored.map((bill) => [bill.kind + "\u0000" + bill.path, bill]))

    const now = new Date()
    const created: (Listed & { hash: string; seenAt: Date })[] = []
    const seen: { kind: Kind; path: string }[] = []
    const changed: (Listed & { hash: string })[] = []

    for (const [id, entry] of listed) {
        const digest = hash(entry)
        const existing = known.get(id)
        const flagged = (existing?.change as { hash?: string } | null)?.hash
        if (!existing) created.push({ ...entry, hash: digest, seenAt: now })
        else if (existing.hash === digest || flagged === digest) seen.push({ kind: entry.kind, path: entry.path })
        else changed.push({ ...entry, hash: digest })
    }

    await db.$transaction([
        db.bill.createMany({ data: created }),
        db.bill.updateMany({
            // The composite-key input of update/delete is not available inside OR, so the pair is
            // matched as itself: kind + path is the table's primary key, the pair is exact.
            where: { OR: seen.map(({ kind, path }) => ({ kind, path })) },
            data: { seenAt: now },
        }),
        ...changed.map((entry) =>
            db.bill.update({
                where: identity(entry.kind, entry.path),
                data: {
                    seenAt: now,
                    change: {
                        hash: entry.hash,
                        url: entry.url,
                        title: entry.title,
                        governmentCouncilAt: entry.governmentCouncilAt?.toISOString() ?? null,
                        ministerialCouncilAt: entry.ministerialCouncilAt?.toISOString() ?? null,
                    },
                    changedAt: now,
                },
            }),
        ),
    ])

    const unlisted = stored.filter((bill) => !listed.has(bill.kind + "\u0000" + bill.path)).length
    const counts = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, 0])) as Record<Kind, number>
    for (const entry of listed.values()) counts[entry.kind]++
    const perKind = (Object.keys(counts) as Kind[]).map((kind) => `${counts[kind]} ${kind}`).join(", ")
    console.log(
        `sgg.gov.ma bills (${page.name}): ${perKind}; ${created.length} new, ${seen.length} unchanged, ` +
            `${changed.length} changed, ${unlisted} no longer listed`,
    )
}

// sgg.gov.ma is slow and sometimes times out: retry a few times before giving up.
async function fetchPage(url: string, attempts = 3): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(5 * 60_000) })
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            return response.text()
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`sgg.gov.ma ${url}: fetch failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

// A page that serves none of its documents is a page whose markup has changed: the pass fails
// rather than reconciling everything away (nothing is deleted — every stored row keeps its state —
// but the operator should look). Today the pages list 243 documents on the Legislation page —
// 29 bills at parliament, 209 distributed to the government's members (a register whose rows
// sometimes name two PDFs), 5 impact studies — and 414 meetings on the governmental-work page,
// which lists one meeting (17.05.2018) twice.
async function listing(page: Page): Promise<Listed[]> {
    const html = await fetchPage(page.url)
    const listings = page.name === "legislation" ? parseLegislation(html) : parseWork(html)
    if (!listings.length) throw new Error(`${page.url} listed nothing (serving changed?)`)
    return listings
}

// The pass runs only when started directly, so bills.test.ts can import the parsers alone.
if (import.meta.main) {
    let failed = false
    for (const page of PAGES) {
        try {
            await reconcile(page, await listing(page))
        } catch (error) {
            failed = true
            console.error(`sgg.gov.ma bills (${page.name}): ${(error as Error).message}`)
        }
    }
    await db.$disconnect()
    process.exit(failed ? 1 : 0)
}
