// The site's REST listing, as the listing pass reads it (WordPress, /wp-json/wp/v2/): the
// category tree of the document roots, the posts of that tree, and each post's deepest
// in-scope category. Plain TypeScript with no Bun API and no database import, so it can be
// exercised against the live site on its own.
import { ROOTS, SITE } from "./portal"

export interface Category {
    id: number
    parent: number
    slug: string
    name: string
}

export interface Post {
    id: number
    link: string
    date: string
    title: { rendered: string }
    categories: number[]
}

const PER_PAGE = 100

// A browser user-agent, the headers the site was probed with (shared/regulators sends the same
// to the portals): it is a WordPress front behind a cache, and the browser answers are what the
// coverage run verified.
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

// Every category of the site, then the whole subtree of each root: the posts filter takes
// exact category ids, not descendants.
export async function subtree(): Promise<Map<number, Category>> {
    const categories: Category[] = []
    const first = await rest<Category>("categories?per_page=100&_fields=id,parent,slug,name")
    categories.push(...first.items)
    for (let page = 2; page <= first.pages; page++)
        categories.push(...(await rest<Category>(`categories?per_page=100&_fields=id,parent,slug,name&page=${page}`)).items)

    const all = new Map(categories.map((category) => [category.id, category]))
    const scope = new Map<number, Category>()
    const frontier = categories.filter((category) => (ROOTS as readonly string[]).includes(category.slug)).map((category) => category.id)
    while (frontier.length) {
        const id = frontier.shift()!
        if (scope.has(id)) continue
        const category = all.get(id)!
        scope.set(id, category)
        for (const child of categories) if (child.parent === id) frontier.push(child.id)
    }
    return scope
}

// Every post of the scope, page by page.
export async function postsOf(ids: number[]): Promise<Post[]> {
    const fields = "id,link,date,title,categories"
    const query = `per_page=${PER_PAGE}&categories=${ids.join(",")}&_fields=${fields}`
    const first = await rest<Post>(`posts?${query}`)
    const posts = [...first.items]
    for (let page = 2; page <= first.pages; page++) posts.push(...(await rest<Post>(`posts?${query}&page=${page}`)).items)
    return posts
}

// The deepest in-scope category of a post, by the site's own name for it: a decision filed
// under "Contrôle des opérations de concentration" reads as that, not as "Avis et décisions".
export function section(post: Post, scope: Map<number, Category>): string | undefined {
    let best: Category | undefined
    let bestDepth = -1
    for (const id of post.categories) {
        const category = scope.get(id)
        if (!category) continue
        let depth = 0
        for (let current = category; current.parent; ) {
            const parent = scope.get(current.parent)
            if (!parent) break
            depth++
            current = parent
        }
        if (depth > bestDepth) {
            best = category
            bestDepth = depth
        }
    }
    return best?.name
}
