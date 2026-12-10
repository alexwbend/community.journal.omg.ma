// Source: the Cour des comptes' publications listed at www.courdescomptes.ma (portal.ts
// records what the site serves and what the corpus takes). The pass walks the
// /publications/ listing once, fetches each publication page it names, reads every PDF those
// pages link, and reconciles the result with the stored rows (shared/regulators: new ones
// created, changed entries flagged). Running it twice is harmless. The
// `courdescomptes.ma` DAG (pipeline/dags/courdescomptes.ma.yaml) runs it daily, then
// archives the PDFs (archive.ts) and reads their text (texts.ts).
//
//   bun run sources/courdescomptes.ma/index.ts
import { done, fetchBody, reconcile, type Listed } from "../shared/regulators"
import { LISTING, parseFiles, parseListing, PORTAL, SITE } from "./portal"

await done(PORTAL, async () => {
    const entries = parseListing(await fetchBody(new URL(LISTING, SITE).toString()))
    console.log(`regulators ${PORTAL}: ${entries.length} publications listed`)

    const listed: Listed[] = []
    for (const entry of entries) {
        const files = parseFiles(await fetchBody(entry.url), entry)
        if (!files.length) console.warn(`regulators ${PORTAL}: ${entry.url} lists no file`)
        listed.push(...files)
    }

    await reconcile(PORTAL, listed)
    return 0
})
