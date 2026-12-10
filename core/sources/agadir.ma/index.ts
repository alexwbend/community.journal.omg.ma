// Source: the acts the communal council of Agadir publishes as PDF files in its council
// sessions category on agadir.ma (WordPress), reconciled with the stored rows
// (shared/regulators: new ones created, changed entries flagged). Running it twice is
// harmless. The `agadir.ma` DAG (pipeline/dags/agadir.ma.yaml) runs it daily, then archives
// the PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/agadir.ma/index.ts
import { decod, done, reconcile, stripLine, type Listed } from "../shared/regulators"
import { LISTINGS, PORTAL, SITE, type Listing } from "./portal"

interface Post {
    id: number
    link: string
    date: string
    title: { rendered: string }
    content: { rendered: string }
}

const PER_PAGE = 100

// A browser user-agent, the headers the site was probed with (shared/regulators sends the same
// to the portals): the browser answers are what the coverage run verified.
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

// The REST API answers with the WordPress envelope: the items, and the page count in
// X-WP-TotalPages. Retried the way shared/regulators retries a page: the site is slow now and
// then; a 4xx is an answer (the route or the page does not exist).
async function rest<T>(route: string, attempts = 3): Promise<{ items: T[]; pages: number }> {
    const url = `${SITE}/wp-json/wp/v2/${route}`
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, {
                headers: { accept: "application/json", "user-agent": UA },
                signal: AbortSignal.timeout(5 * 60_000),
            })
            if (!response.ok) throw new Error(`${url}: ${response.status}`)
            return {
                items: (await response.json()) as T[],
                pages: Number(response.headers.get("x-wp-totalpages") ?? 1),
            }
        } catch (error) {
            if (attempt >= attempts) throw error
            console.warn(`regulators: ${url} failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`)
            await new Promise((resolve) => setTimeout(resolve, attempt * 10_000))
        }
    }
}

// WordPress renders titles as HTML, entities and all ("&#8211;"); strip the tags, then the
// numeric entities stripLine leaves.
function clean(html: string): string {
    return stripLine(html).replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
}

// One listing's posts, page by page: each post's content links the acts as PDF files (the
// Google Drive link and the .zip some posts carry are not .pdf, so they are skipped). A post
// without any PDF is logged and skipped.
async function walk(listing: Listing): Promise<Listed[]> {
    const listed: Listed[] = []
    const fields = "id,link,date,title,content"
    const query = `posts?categories=${listing.category}&per_page=${PER_PAGE}&_fields=${fields}`
    for (let page = 1; ; page++) {
        const { items, pages } = await rest<Post>(`${query}&page=${page}`)
        for (const post of items) {
            const title = clean(post.title.rendered)
            const date = new Date(`${post.date.slice(0, 10)}T00:00:00Z`)
            const documents = [...post.content.rendered.matchAll(/href="([^"]+\.pdf[^"]*)"/gi)]
            if (documents.length === 0) {
                console.warn(`regulators ${PORTAL}: ${post.link} carries no PDF; skipped`)
                continue
            }
            for (const document of documents) {
                const url = new URL(document[1]!.replace(/&amp;/g, "&"), post.link)
                listed.push({ id: decod(url.pathname), title, section: listing.section, date, url: url.toString() })
            }
        }
        console.log(`regulators ${PORTAL}: ${listing.section} page ${page}/${pages} read (${items.length} posts)`)
        if (page >= pages) break
        if (page === 100) throw new Error(`${listing.section}: more than 100 pages; is the pager stuck?`)
    }
    return listed
}

await done(PORTAL, async () => {
    const listed: Listed[] = []
    for (const listing of LISTINGS) listed.push(...(await walk(listing)))
    await reconcile(PORTAL, listed)
    return 0
})
