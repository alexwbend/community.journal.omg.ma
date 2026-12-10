// The Akoma Ntoso pass of the digits.solutions seed (called by seed.ts, after the vision pages):
// imports its converted acts (its laboratory/corpus/akn/<issue>-<position>.xml — 28 documents,
// all schema-valid, fidelity 99–100% under its own gate, incl. loi 9-88 and the finance laws of
// 2007 and 2014) into the lake, one per text: the XML at its manifestation key in R2, the FRBR
// spine row beside it. The gate runs again here (core/services/akn), against our own stored body,
// so the rows carry what a fresh check finds — and anything that would fail it still lands
// (invalid, its error kept), for the review queue rather than the bin.
//
//   - A row of another source is never overwritten; one of digits.solutions' is written where a
//     field differs, so a re-run changes nothing.
//   - A document whose text has no stored body (an entry the texts pass missed) is skipped and
//     counted — the fidelity gate cannot judge without the source.
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import db from "../../services/database"
import type { Line } from "../../services/pages"
import { checkAct } from "../../services/akn"
import { hashOf } from "../../services/lake"
import { store } from "../../services/lake/artifact"
import { project } from "../../services/lake/project"
import { issueNumbers, SOURCE } from "./map"

const LANGUAGE = "ar" // digits.solutions converted texts of the Arabic edition only

export async function seedAknDocuments(folder: string, dry: boolean): Promise<void> {
    const started = performance.now()
    const seconds = () => `${((performance.now() - started) / 1000).toFixed(1)}s`
    const path = join(folder, "akn")
    const digits = new Map((await readdir(path)).filter((name) => name.endsWith(".xml")).sort().map((name) => {
        const parts = name.replace(/\.xml$/, "").split("-")
        return [name, { number: parts.slice(0, -1).join("-"), position: Number(parts.at(-1)) }]
    }))

    // The texts these documents convert, and the lake artifacts already stored for them.
    const keys = [...digits.values()]
    const texts = new Map((await db.text.findMany({
        where: { language: LANGUAGE, OR: keys.map((key) => ({ number: key.number, position: key.position })) },
        select: {
            number: true,
            position: true,
            lines: true,
            source: true,
            Manifestation: { select: { hash: true, valid: true, schemaError: true, fidelity: true, precision: true, source: true } },
        },
    })).map((text) => [`${text.number}#${text.position}`, text]))
    console.log(`\nakn documents: ${digits.size} files, ${texts.size} texts found of them (${seconds()})`)

    // Cross-check against the issue aliases: a document whose issue number we know under another
    // spelling points at nothing; count it, do not guess.
    const skipped: string[] = []
    const kept: string[] = []
    const invalid: string[] = []
    const judged: { label: string; check: ReturnType<typeof checkAct> }[] = []
    let inserted = 0
    let updated = 0
    let unchanged = 0

    for (const [name, key] of digits) {
        const text = texts.get(`${key.number}#${key.position}`)
        if (!text?.lines) {
            skipped.push(`${LANGUAGE}/${key.number}#${key.position}`)
            continue
        }
        const label = `${LANGUAGE}/${key.number}#${key.position}`
        const xml = await Bun.file(join(path, name)).text()
        const source = (text.lines as Line[]).map((line) => line.text).join("\n")
        const check = checkAct(source, xml)
        judged.push({ label, check })
        if (!check.valid) invalid.push(`${label}: ${check.schemaError}`)

        const existing = text.Manifestation
        if (existing && existing.source !== SOURCE) {
            kept.push(label)
            continue
        }
        const differs =
            !existing ||
            existing.hash !== hashOf(xml) ||
            existing.valid !== check.valid ||
            existing.schemaError !== check.schemaError ||
            Number(existing.fidelity) !== check.fidelity ||
            Number(existing.precision) !== check.precision
        if (dry || !differs) {
            if (!dry) unchanged++
            continue
        }
        if (dry) continue
        // The lake is the store: the artifact at its manifestation key in R2, then the spine row.
        await project(
            [{
                language: LANGUAGE,
                number: key.number,
                position: key.position,
                xml,
                valid: check.valid,
                schemaError: check.schemaError,
                fidelity: check.fidelity,
                precision: check.precision,
                source: SOURCE,
                seededAt: new Date(),
            }],
            { store },
        )
        if (existing) updated++
        else inserted++
    }

    console.log(`akn documents imported: ${inserted + updated + unchanged + kept.length} of ${digits.size}${dry ? " (dry run: nothing written)" : ""}`)
    console.log(`  inserted ${inserted}, updated ${updated}, unchanged ${unchanged}, other sources' kept ${kept.length}`)
    console.log(`  text missing, skipped: ${skipped.length}${skipped.length ? `   e.g. ${skipped.slice(0, 4).join("; ")}` : ""}`)
    console.log(`  invalid against the schema: ${invalid.length}${invalid.length ? `   ${invalid[0]}` : ""}`)
    if (judged.length) {
        const fidelities = judged.map((row) => row.check.fidelity)
        const precisions = judged.map((row) => row.check.precision)
        const weakest = judged.reduce((low, row) => (row.check.fidelity < low.check.fidelity ? row : low))
        const loosest = judged.reduce((low, row) => (row.check.precision < low.check.precision ? row : low))
        console.log(
            `  gate: fidelity ${Math.min(...fidelities)}–${Math.max(...fidelities)}% (lowest ${weakest.label}: ${weakest.check.fidelity}%), ` +
            `precision ${Math.min(...precisions)}–${Math.max(...precisions)}% (lowest ${loosest.label}: ${loosest.check.precision}%), ` +
            `${judged.reduce((sum, row) => sum + row.check.articles, 0)} articles, ${judged.reduce((sum, row) => sum + row.check.refs, 0)} refs, ` +
            `${judged.reduce((sum, row) => sum + row.check.words.source, 0)} source words`,
        )
    }
    for (const where of kept) console.log(`kept: ${where}`)
    console.log(`akn documents done in ${seconds()}`)
}
