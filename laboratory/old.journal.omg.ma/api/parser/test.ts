import { writeFile } from "node:fs/promises"
import Markleft, { groupFragments, groupBy, getDocumentFingerprint } from "./markleft2"

const DEFAULT_URL = "https://<public-r2-bucket>.r2.dev/7462.pdf"
const url = process.argv[2] || DEFAULT_URL

console.log(`Parsing: ${url}\n`)

const markleft = new Markleft(url)
const fragments = await markleft.parse()

console.log(`Total fragments: ${fragments.length}`)
console.log(`Document fingerprint: ${getDocumentFingerprint(fragments)}`)

// Group by page using the new grouper
const pageGroups = groupFragments(fragments, "page")

// Show summary per page
for (const pageGroup of pageGroups) {
    const page = pageGroup.key
    const pageFragments = pageGroup.fragments
    console.log(`\n=== Page ${page} (${pageFragments.length} fragments) ===`)

    // Group by lines using the new grouper
    const lineGroups = groupFragments(pageFragments, "line", { lineThreshold: 5 })

    for (const lineGroup of lineGroups.slice(0, 10)) {
        console.log(`\n  Y≈${lineGroup.key}:`)
        for (const f of lineGroup.fragments) {
            const isRTL = /[\u0600-\u06FF]/.test(f.text)
            const fontShort = f.baseFont.replace("/", "").substring(0, 20)
            console.log(
                `    [${f.state.x.toFixed(1).padStart(6)}, ${fontShort.padEnd(20)}] "${f.text}" ${isRTL ? "(RTL)" : "(LTR)"}`
            )
        }
    }

    if (lineGroups.length > 10) {
        console.log(`\n  ... and ${lineGroups.length - 10} more lines`)
    }
}

// Demo: Chained grouping - page -> column -> line
console.log("\n\n=== Chained Grouping Demo (Page 1, Right Column, First 5 Lines) ===")
const page1Fragments = pageGroups.find((g) => g.key === 1)?.fragments || []
const chainedGroups = groupBy(page1Fragments).by("column").by("line").result()

const rightColumnLines = chainedGroups.filter((g) => String(g.key).includes("/right"))
for (const group of rightColumnLines.slice(0, 5)) {
    console.log(`\n  ${group.key}:`)
    for (const f of group.fragments) {
        console.log(`    "${f.text}"`)
    }
}

// Column Analysis using grouper
console.log("\n\n=== Column Analysis (Page 1) ===")
const columnGroups = groupFragments(page1Fragments, "column")
for (const col of columnGroups) {
    console.log(`${col.key}: ${col.fragments.length} fragments`)
}

// Font analysis using grouper
console.log("\n\n=== Font Analysis (Style Groups) ===")
const styleGroups = groupFragments(fragments, "style")
const sortedStyles = styleGroups.sort((a, b) => b.fragments.length - a.fragments.length)
for (const group of sortedStyles.slice(0, 10)) {
    const hasArabic = group.fragments.some((f) => /[\u0600-\u06FF]/.test(f.text))
    const hasLatin = group.fragments.some((f) => /[a-zA-Z0-9]/.test(f.text))
    const type = hasArabic && hasLatin ? "mixed" : hasArabic ? "Arabic" : "Latin"
    console.log(`  ${String(group.key).padEnd(30)} ${group.fragments.length.toString().padStart(5)} fragments (${type})`)
}

// Write full output for detailed inspection
await writeFile("markleft-debug.json", JSON.stringify(fragments, null, 2))
console.log("\n\nFull output written to markleft-debug.json")
