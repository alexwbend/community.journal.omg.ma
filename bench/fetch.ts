// Fetch the data a bench task needs into bench/data (gitignored): a run reads local
// files, never the network.
//   tsx bench/fetch.ts [mizanqa]
// The Hugging Face datasets server pages the rows out as JSON, so no token is needed
// for a public dataset; HF_TOKEN is passed when one is set (private or rate-limited).
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

const PAGE = 100

interface Source {
    dataset: string
    config: string
    split: string
    out: string
    convert(row: Record<string, unknown>): Record<string, unknown>
}

const SOURCES: Record<string, Source> = {
    mizanqa: {
        dataset: "adlbh/MizanQA-v0",
        config: "default",
        split: "train",
        out: join(import.meta.dirname, "data", "mizanqa.jsonl"),
        // The task's own row shape ({question, options, answers, category}): the
        // dataset's answers are option indices, while the task compares option
        // texts (a prediction is texts, so permutation stays valid).
        convert(row) {
            const options = row.options as string[]
            const answers = (row.answer as number[]).map((index) => options[index]).filter((option): option is string => option !== undefined)
            return { question: row.question, options, answers, category: row.category }
        },
    },
}

async function fetchAll(source: Source): Promise<Record<string, unknown>[]> {
    const rows: Record<string, unknown>[] = []
    for (let offset = 0; ; offset += PAGE) {
        const url = new URL("https://datasets-server.huggingface.co/rows")
        url.searchParams.set("dataset", source.dataset)
        url.searchParams.set("config", source.config)
        url.searchParams.set("split", source.split)
        url.searchParams.set("offset", String(offset))
        url.searchParams.set("length", String(PAGE))
        const response = await fetch(url, { headers: process.env.HF_TOKEN ? { authorization: `Bearer ${process.env.HF_TOKEN}` } : {} })
        if (!response.ok) throw new Error(`${source.dataset}: HTTP ${response.status} ${await response.text()}`)
        const page = (await response.json()) as { rows: { row: Record<string, unknown> }[]; num_rows_total: number }
        rows.push(...page.rows.map((entry) => entry.row))
        if (page.rows.length < PAGE || rows.length >= page.num_rows_total) break
    }
    return rows
}

const selected = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))
for (const [name, source] of Object.entries(SOURCES)) {
    if (selected.length && !selected.includes(name)) continue
    const rows = await fetchAll(source)
    await mkdir(dirname(source.out), { recursive: true })
    await writeFile(source.out, rows.map((row) => JSON.stringify(source.convert(row))).join("\n") + "\n")
    console.log(`${name}: ${rows.length} rows -> ${source.out}`)
}
