// MizanQA (Bahaj & Ghogho, UM6P; EACL 2026) as a bench task. The dataset is not
// committed here (CC BY-NC-SA 4.0): `npm run bench:fetch` pages adlbh/MizanQA-v0
// into bench/data/mizanqa.jsonl, one {question, options, answers, category} per
// line; MIZANQA_PATH overrides the file.
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { parseOptions, type Item, type Task } from "../lib"

interface Row {
    question: string
    options: (string | { key: string; text: string })[]
    answers: string[]
    category?: string
}

const task: Task = {
    manifest: {
        id: "mizanqa",
        title: "MizanQA (Moroccan legal MCQ)",
        version: "v0",
        licence: "CC BY-NC-SA 4.0",
        languages: ["ar"],
        kind: "mcq",
        slices: ["category", "optionCount", "permutation"],
        scorer: "mcq-set",
        source: { kind: "hf", id: "adlbh/MizanQA-v0" },
        contamination: "unknown",
        paper: "https://arxiv.org/abs/2508.16357",
    },
    async load() {
        const path = process.env.MIZANQA_PATH ?? join(import.meta.dirname, "..", "data", "mizanqa.jsonl")
        const text = await readFile(path, "utf8").catch(() => {
            throw new Error(`no MizanQA data at ${path} (npm run bench:fetch, or set MIZANQA_PATH)`)
        })
        const rows = text
            .split("\n")
            .filter((line) => line.trim())
            .map((line) => JSON.parse(line) as Row)
        return rows.map((row, index): Item => {
            const options = row.options.map((option) => (typeof option === "string" ? option : option.text))
            // Answers may be letters (A, B, ...) or texts: letters resolve to the option text.
            const answers = row.answers.map((answer) => {
                const key = answer.trim().toUpperCase()
                const position = key.length === 1 ? key.charCodeAt(0) - 65 : -1
                return position >= 0 && position < options.length ? options[position]! : answer
            })
            return {
                id: `mizanqa-${index}`,
                question: row.question,
                options,
                answers,
                slices: { category: row.category ?? "unknown", optionCount: String(options.length) },
            }
        })
    },
    render(item) {
        const options = (item.options ?? []).map((option, index) => `${String.fromCharCode(65 + index)}. ${option}`).join("\n")
        return `أجب عن السؤال حول القانون المغربي باختيار كل الخيارات الصحيحة.\nالسؤال: ${item.question}\nالخيارات:\n${options}\nأجب فقط بمصفوفة JSON تحتوي على نصوص الخيارات الصحيحة بالضبط، دون أي نص آخر.`
    },
    parse(answer, item) {
        return { selected: parseOptions(answer).filter((option) => (item.options ?? []).includes(option)) }
    },
}

export default task
