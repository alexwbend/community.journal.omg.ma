// MizanQA (Bahaj & Ghogho, UM6P; EACL 2026) as a bench task. The dataset is not
// committed here: point MIZANQA_PATH at a JSONL export of adlbh/MizanQA-v0, one
// {question, options, answers, category} per line. Its licence is CC BY-NC-SA 4.0.
import { readFile } from "node:fs/promises"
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
    },
    async load() {
        const path = process.env.MIZANQA_PATH
        if (!path) throw new Error("MIZANQA_PATH is not set (JSONL export of adlbh/MizanQA-v0)")
        const rows = (await readFile(path, "utf8"))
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
        return `أجب عن السؤال حول القانون المغربي باختيار كل الخيارات الصحيحة (نص الخيار كما هو).\nالسؤال: ${item.question}\nالخيارات:\n${options}`
    },
    parse(answer, item) {
        return { selected: parseOptions(answer).filter((option) => (item.options ?? []).includes(option)) }
    },
}

export default task
