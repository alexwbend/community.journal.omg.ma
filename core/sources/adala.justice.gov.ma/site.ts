// What adala.justice.gov.ma (the Ministry of Justice legal portal, Next.js) presents to a pass:
// one HTML page per fountain, each carrying its data in the `__NEXT_DATA__` script a
// server-rendered page ships. No JSON API exists — the plausible ones answered 404 when probed
// (only the file server answers: /api/uploads), so the passes read what the pages render.
//
// The two fountains (see schema.prisma for how the portal versions a text):
//
//   /search?term=&themes=&start_date=&end_date=&page=N     the index of consolidated texts —
//          every file the portal serves today, 15 a page, a stable order (probed: the same
//          pages twice in a row, same items, same order). ~560 pages over the whole corpus.
//   /new_releases?page=N                                    the مستجدات feed — every
//          publication row, 16 a page, newest first (rows re-announce on revision, dated).
//
// The site answers bursts fine; the passes walk pages with a politeness delay anyway
// (ADALA_PAGE_DELAY_MS, default 300 ms) and retry transient failures before giving up.
export const SITE = "https://adala.justice.gov.ma"

// A page's `props.pageProps`, as the passes use it.
export function data(html: string): Record<string, unknown> {
    const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s)
    if (!match) throw new Error("no __NEXT_DATA__ in the page")
    const parsed = JSON.parse(match[1]!) as { props?: { pageProps?: Record<string, unknown> } }
    if (!parsed.props?.pageProps) throw new Error("page without pageProps")
    return parsed.props.pageProps
}

// A fetched page's bytes, decoded as UTF-8 (the portal serves Arabic; a BOM would be long gone).
async function text(response: Response): Promise<string> {
    return new TextDecoder("utf-8").decode(new Uint8Array(await response.arrayBuffer()))
}

// The payload one fountain page yields, walked and retried by the passes.
export interface Page<T> {
    items: T[]
    total: number // the fountain's own count (searchResult.total, meta.totalItems)
}

// Fetches one page of a fountain, with the transient-failure retries the flaky network needs:
// status 4xx/5xx or a thrown AbortError; a few attempts with growing waits, then give up.
export async function fetchPage(url: string, attempts = 3): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                headers: { accept: "text/html,application/xhtml+xml", "accept-language": "ar,fr;q=0.8,en;q=0.4" },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (!response.ok) throw new Error(`${response.status}`)
            return await text(response)
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`adala.justice.gov.ma: page failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await Bun.sleep(attempt * 10_000)
        }
    }
}

export async function fetchTextsPage(page: number): Promise<Page<TextItem>> {
    const props = data(await fetchPage(`${SITE}/search?term=&themes=&start_date=&end_date=&page=${page}`))
    const result = props.searchResult as { total?: number; data?: unknown[] } | undefined
    // fileMeta is the portal's metadata a search hit carries; every field can be absent.
    return {
        items: ((result?.data ?? []) as Record<string, unknown>[]).map((raw) => toItem(raw)),
        total: result?.total ?? 0,
    }
}

export async function fetchFeedPage(page: number): Promise<Page<FeedRow>> {
    const props = data(await fetchPage(`${SITE}/new_releases?page=${page}`))
    const meta = props.meta as { totalItems?: number } | undefined
    const rows = (props.latestReleases ?? []) as Record<string, unknown>[]
    return { items: rows.map(toRow), total: meta?.totalItems ?? 0 }
}

// The fountains' shared kind of file identity: the portal's own path, e.g.
// `uploads/2026/11/27/قرار … رقم 3.44.26 صيغة محينة-1795796855366.pdf`, URL-encoded when
// requested as `/api/<path>`. The stamp before .pdf is the upload epoch, in milliseconds.
// The key every adala PDF is stored under in R2 (its own prefix, never the issues' `ar/`/`fr/`).
export function key(path: string): string {
    return `adala/${path}`
}

// The file's download URL on the portal.
export function fileUrl(path: string): string {
    return `${SITE}/api/${path}`
}

// The upload instant carried in the file's path, when the path has the portal's
// `<epoch ms>.pdf` suffix; null on the older `uploads/adala/<slug>.pdf` paths.
export function uploadedAt(path: string): Date | null {
    const match = path.match(/-(\d{13})\.pdf$/)
    return match ? new Date(Number(match[1])) : null
}

function string(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value : null
}

function trimmed(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
}

// A date the portal floats in as `2026-11-27T00:00:00.000Z` or throws at `Date("…")`; null-safe.
function date(value: unknown): Date | null {
    if (typeof value !== "string" || value.trim() === "" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}

// What the portal's own type names carry, `{"id": 8, "name": "قرار مشترك"}`.
function named(value: unknown): { id: number | null; name: string | null } {
    const object = value as { id?: unknown; name?: unknown } | null | undefined
    return { id: typeof object?.id === "number" ? object.id : null, name: trimmed(object?.name) }
}

// One item of the consolidated-texts index: the file (the version), as seen above.
export interface TextItem {
    path: string
    name: string | null
    language: string // "ar" | "fr", lowercased
    lawNumber: string | null
    lawTypeId: number | null
    lawType: string | null
    themeId: number | null
    theme: string | null
    folderId: number | null
    folder: string | null
    object: string | null
    keywords: string | null
    date: Date | null
}

function toItem(raw: Record<string, unknown>): TextItem {
    const meta = (raw.fileMeta ?? {}) as Record<string, unknown>
    const lawType = named(meta.LawType)
    const theme = named(meta.theme)
    const folder = named(meta.fileRessource)
    return {
        path: trimmed(raw.path) ?? "",
        name: trimmed(raw.name),
        language: (trimmed(raw.language) ?? "ar").toLowerCase(),
        lawNumber: trimmed(meta.lawNumber),
        lawTypeId: lawType.id,
        lawType: lawType.name,
        themeId: theme.id,
        theme: theme.name,
        folderId: folder.id,
        folder: folder.name,
        object: trimmed(meta.object),
        keywords: trimmed(meta.keywords),
        date: date(meta.gregorianDate),
    }
}

// One row of the مستجدات feed: a publication event (schema.prisma, AdalaRelease).
export interface FeedRow {
    id: number
    title: string | null
    object: string | null
    lawNumber: string | null
    related: string | null
    keywords: string | null
    filePath: string
    fileName: string | null
    lawTypeId: number | null
    lawType: string | null
    themeId: number | null
    theme: string | null
    mainFolderParentId: number | null
    hijriDate: string | null
    gregorianDate: Date | null
    sggPublishingDate: Date | null
    publishingDate: Date | null
}

function toRow(raw: Record<string, unknown>): FeedRow {
    const file = (raw.File ?? {}) as Record<string, unknown>
    const lawType = named(raw.LawType)
    const theme = named(raw.theme)
    return {
        id: Number(raw.id),
        title: trimmed(raw.title),
        object: trimmed(raw.object),
        lawNumber: trimmed(raw.lawNumber),
        related: trimmed(raw.related),
        keywords: trimmed(raw.keywords),
        filePath: trimmed(file.path) ?? "",
        fileName: trimmed(file.name),
        lawTypeId: lawType.id,
        lawType: lawType.name,
        themeId: theme.id,
        theme: theme.name,
        mainFolderParentId: typeof raw.mainFolderParentId === "number" ? raw.mainFolderParentId : null,
        hijriDate: string(raw.hijiriDate),
        gregorianDate: date(raw.gregorianDate),
        sggPublishingDate: date(raw.sggPublishingDate),
        publishingDate: date(raw.publishingDate),
    }
}
