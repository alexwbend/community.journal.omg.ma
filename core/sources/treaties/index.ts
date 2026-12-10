// The treaty status check: the reviewed table (services/treaties/status.yaml) against the
// corpus. It validates every record (a dated fact with its source, or an explicit unknown), then
// walks the texts of the conventions editions and reports each one the table does not link
// (approvalLink: by the entry's text number, then its title). Nothing is written: the table is
// reviewed by hand from sources that state the facts (UN Treaty Collection), never guessed from
// the approval law, and an unknown status is never read as in force (isInForce).
//
// The `treaties` DAG (pipeline/dags/treaties.yaml) runs it nightly, after the sgg.gov.ma DAG has
// listed and archived the editions.
//
//   bun run sources/treaties/index.ts
import db from "../../services/database"
import { approvalLink, isInForce, treaties, validate } from "../../services/treaties/status"

const CONVENTIONS = ["ar-conventions", "fr-conventions"]

const table = treaties()
const problems = table.flatMap(validate)
for (const problem of problems) console.error(`treaties: ${problem}`)
if (problems.length) {
    console.error(`treaties: the table is not readable (${problems.length} problems); fix status.yaml`)
    process.exit(1)
}

// The corpus's treaty texts: the entries of the conventions editions. A database that is not
// reachable still lets the table itself be validated (the local case); the cross-check is the
// part that needs the corpus.
let entries: { language: string; number: string; position: number; textNumber: string | null; title: string | null }[] = []
try {
    entries = await db.entry.findMany({
        where: { language: { in: CONVENTIONS } },
        select: { language: true, number: true, position: true, textNumber: true, title: true },
        orderBy: [{ language: "asc" }, { number: "asc" }, { position: "asc" }],
    })
} catch (error) {
    console.warn(`treaties: database unreachable, table checked alone (${error instanceof Error ? error.message : error})`)
    console.log(`treaties: ${table.length} reviewed, ${table.filter(isInForce).length} in force`)
    process.exit(0)
}

let unlinked = 0
for (const entry of entries) {
    const treaty = approvalLink(entry, table)
    if (treaty) continue
    unlinked++
    console.warn(`treaties: ${entry.language}/${entry.number}#${entry.position} ${entry.textNumber ?? "(no number)"} has no status record`)
}
console.log(
    `treaties: ${table.length} reviewed, ${table.filter(isInForce).length} in force, ` +
        `${entries.length} convention entries held, ${unlinked} without a status record`,
)
process.exit(0)
