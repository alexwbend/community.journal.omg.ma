// Source: the documents the Conseil de la concurrence publishes on conseil-concurrence.ma
// (WordPress) as files on its posts' pages, in the Avis & décisions, Publications and Lignes
// directrices category trees (portal.ts says what stays out and why). The pass walks the
// site's REST listing of those trees (posts.ts), reads each post's page for the files it
// links (parse.ts), and reconciles the result with the stored RegulatorDocument rows
// (shared/regulators: new ones created, changed entries flagged, nothing overwritten).
// Running it twice is harmless. The `conseil-concurrence.ma` DAG
// (pipeline/dags/conseil-concurrence.ma.yaml) runs it daily, then archives the PDFs
// (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/conseil-concurrence.ma/index.ts
import { decod, fetchBody, reconcile, stripLine, done, type Listed } from "../shared/regulators"
import { files } from "./parse"
import { PORTAL } from "./portal"
import { postsOf, section, subtree } from "./posts"

// WordPress renders titles as HTML, entities and all ("&#8211;"); strip the tags, then the
// numeric entities stripLine leaves.
function clean(html: string): string {
    return stripLine(html).replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
}

await done(PORTAL, async () => {
    const scope = await subtree()
    const posts = await postsOf([...scope.keys()])
    const listed = new Map<string, Listed>()
    let duplicates = 0
    let failed = 0

    for (const [position, post] of posts.entries()) {
        try {
            const html = await fetchBody(post.link)
            const title = clean(post.title.rendered)
            const where = section(post, scope)
            for (const href of files(html)) {
                const url = new URL(href, post.link)
                if (!url.pathname.toLowerCase().endsWith(".pdf")) {
                    console.warn(`regulators ${PORTAL}: ${url} is not a PDF; skipped`)
                    continue
                }
                const id = decod(url.pathname)
                if (listed.has(id)) {
                    duplicates++
                    continue
                }
                listed.set(id, { id, title, section: where, date: new Date(post.date), url: url.toString() })
            }
        } catch (error) {
            failed++
            console.error(`regulators ${PORTAL}: ${post.link}: ${(error as Error).message}`)
        }
        if ((position + 1) % 25 === 0) console.log(`regulators ${PORTAL}: ${position + 1}/${posts.length} posts read, ${listed.size} files listed`)
    }

    console.log(
        `regulators ${PORTAL}: ${posts.length} posts, ${listed.size} files listed, ` +
            `${duplicates} listed more than once (kept the first), ${failed} posts failed`,
    )
    await reconcile(PORTAL, [...listed.values()])
    return failed
})
