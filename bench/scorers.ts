// The scorers: one pure function per metric family, keyed by manifest.scorer.
// MCQ multi-answer metrics follow the published MizanQA family (ACC, F1-like, PMPA, ECE)
// so a journal number is comparable with the benchmark it comes from.
import type { Item, Prediction } from "./lib"

export interface Row {
    item: Item
    prediction: Prediction
}

export type Metrics = Record<string, number>

export interface Scorer {
    id: string
    primary: string
    score(rows: Row[]): Metrics
}

function ece(pairs: [number, boolean][], bins = 10): number {
    if (!pairs.length) return 0
    let total = 0
    for (let bin = 0; bin < bins; bin++) {
        const low = bin / bins
        const high = (bin + 1) / bins
        const inside = pairs.filter(([confidence]) => confidence > low && confidence <= high)
        if (!inside.length) continue
        const confidence = inside.reduce((sum, [value]) => sum + value, 0) / inside.length
        const accuracy = inside.filter(([, correct]) => correct).length / inside.length
        total += (inside.length / pairs.length) * Math.abs(confidence - accuracy)
    }
    return total
}

export const mcq: Scorer = {
    id: "mcq-set",
    primary: "acc",
    score(rows) {
        let acc = 0
        let f1 = 0
        let f1Penalised = 0
        let pmpa = 0
        let pmpaHalf = 0
        const calibration: [number, boolean][] = []
        for (const { item, prediction } of rows) {
            const gold = new Set(item.answers ?? [])
            const selected = new Set(prediction.selected)
            const truePositives = [...selected].filter((option) => gold.has(option)).length
            const falsePositives = selected.size - truePositives
            const falseNegatives = gold.size - truePositives
            const exact = falsePositives === 0 && falseNegatives === 0
            acc += exact ? 1 : 0
            const precision = truePositives / Math.max(1, truePositives + falsePositives)
            const recall = truePositives / Math.max(1, truePositives + falseNegatives)
            f1 += precision + recall ? (2 * precision * recall) / (precision + recall) : 0
            const strict = truePositives / Math.max(1, truePositives + 2 * falsePositives)
            f1Penalised += strict + recall ? (2 * strict * recall) / (strict + recall) : 0
            pmpa += Math.max(0, Math.min(1, (truePositives - falsePositives) / Math.max(1, gold.size)))
            pmpaHalf += Math.max(0, Math.min(1, (truePositives - 0.5 * falsePositives) / Math.max(1, gold.size)))
            if (prediction.confidence) calibration.push([Math.max(...Object.values(prediction.confidence)), exact])
        }
        const n = Math.max(1, rows.length)
        return {
            n: rows.length,
            acc: acc / n,
            f1_like_1: f1 / n,
            f1_like_2: f1Penalised / n,
            pmpa_1: pmpa / n,
            pmpa_0_5: pmpaHalf / n,
            ece_opt: ece(calibration),
        }
    },
}

export const ranking: Scorer = {
    id: "ranking",
    primary: "mrr",
    score(rows) {
        let recall = 0
        let mrr = 0
        let ndcg = 0
        for (const { item, prediction } of rows) {
            const gold = new Set(item.answers ?? [])
            const ranked = prediction.selected
            recall += [...gold].filter((id) => ranked.includes(id)).length / Math.max(1, gold.size)
            const first = ranked.findIndex((id) => gold.has(id))
            mrr += first === -1 ? 0 : 1 / (first + 1)
            const dcg = ranked.reduce((sum, id, index) => sum + (gold.has(id) ? 1 / Math.log2(index + 2) : 0), 0)
            const ideal = Array.from({ length: Math.min(gold.size, ranked.length) }, (_, index) => 1 / Math.log2(index + 2)).reduce((a, b) => a + b, 0)
            ndcg += ideal ? dcg / ideal : 0
        }
        const n = Math.max(1, rows.length)
        return { n: rows.length, recall: recall / n, mrr: mrr / n, ndcg: ndcg / n }
    },
}

export const scorers: Record<string, Scorer> = { [mcq.id]: mcq, [ranking.id]: ranking }
