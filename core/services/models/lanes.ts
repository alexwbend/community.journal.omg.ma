// The lanes: which models may answer each kind of work, in the order they are preferred, and the
// rules a stand-in must meet. A stage names a lane, never a model; the models service picks, per
// run, the first model of the lane whose provider has its key and is not paused for credit
// (index.ts: resolve). So a missing key or a spent account moves the work to the next model
// instead of stopping the stage, and only a lane with no callable model at all waits — cleanly,
// one line naming every model and why it was passed over, never a failed attempt.
//
// The rules, checked when a lane is read (a broken lane throws: it is configuration, loud):
//
//   models      the allow-list, in order. Nothing outside it ever answers the lane's work.
//   images      the lane sends images: every model must read them (prices.ts: images).
//   ceiling     USD per MTok of output a stand-in may cost; the first model is exempt (someone
//               chose it). Over the ceiling, a stand-in is dropped from the lane.
//   fallback    false: the first model only — a lane whose answers nothing checks afterwards.
//
// Every lane here is checked downstream, which is what makes standing in safe: vision feeds the
// index's verification and the texts' opening and closing checks; akn and rules answers pass a
// gate (schema, fidelity, grounding) before anything is stored, whichever model wrote them.
//
// MODELS_<LANE> (the lane's name upper-cased, "-" as "_") replaces a lane's list:
//   MODELS_VISION=google/gemini-3.8-flash,claude-sonnet-5-5
// The older one-model dials (AKN_MODEL, PAGES_VISION_MODEL, …) still work: their model goes first,
// the lane's own list follows as its stand-ins.
import type { Price } from "./prices"

export interface Lane {
    models: string[]
    images?: boolean
    ceiling?: number
    fallback?: boolean // default true
    legacy?: string // the one-model env dial this lane replaces
}

export const LANES = {
    // A scanned page read into lines (services/pages): the index's scanned tables of contents and
    // the texts' scanned bodies. Gemini first (on a hand-checked page it misread no word); Sonnet
    // reads Arabic scans as well at about twice the price a page. Opus stays out: over the ceiling.
    // Savant leads while it is the only keyed vision model: it read rendered test pages exactly.
    vision: { models: ["subq-savant-1.4", "google/gemini-3.8-flash", "claude-sonnet-5-5"], images: true, ceiling: 10, legacy: "PAGES_VISION_MODEL" },
    // A parsed text's first conversion to Akoma Ntoso, then its retry with the gate's findings.
    // Savant leads: its account bills, while Anthropic's is paused for credit.
    akn: { models: ["subq-savant-1.4", "claude-sonnet-5-5", "z-ai/glm-5.3-flash"], legacy: "AKN_MODEL" },
    "akn-retry": { models: ["subq-savant-1.4", "claude-opus-5-5", "z-ai/glm-5.3"], legacy: "AKN_RETRY_MODEL" },
    // A stored act's LegalRuleML companion, then its retry: what the first reading gets wrong goes
    // back with the gate's findings, as akn's retry does.
    rules: { models: ["subq-savant-1.4", "z-ai/glm-5.3-flash", "claude-sonnet-5-5"], legacy: "RULES_MODEL" },
    "rules-retry": { models: ["subq-savant-1.4", "claude-opus-5-5", "z-ai/glm-5.3"], legacy: "RULES_RETRY_MODEL" },
    // Classifying index entries (enrichers/categorize.ts): a decision model's typed answers, not
    // generated text - Snap scores every option in one call.
    categorize: { models: ["subq-snap-1.3"] },
} satisfies Record<string, Lane>

export type LaneName = keyof typeof LANES

const envName = (lane: string): string => `MODELS_${lane.toUpperCase().replaceAll("-", "_")}`

// A lane's models as configured: MODELS_<LANE>, else the legacy dial's model ahead of the lane's
// own list, then the rules applied. Throws on a lane that breaks them.
export function laneModels(
    name: string,
    prices: Record<string, Price>,
    lanes: Record<string, Lane> = LANES,
    env: Record<string, string | undefined> = process.env,
): string[] {
    const lane = lanes[name]
    if (!lane) throw new Error(`unknown model lane ${name}: add it to services/models/lanes.ts`)
    const listed = env[envName(name)]?.trim()
    const legacy = lane.legacy ? env[lane.legacy]?.trim() : undefined
    const configured = listed
        ? listed.split(",").map((model) => model.trim()).filter(Boolean)
        : [...(legacy ? [legacy] : []), ...lane.models]
    const models = [...new Set(configured)]
    if (!models.length) throw new Error(`model lane ${name} lists no model`)

    for (const model of models) {
        const price = prices[model]
        if (!price) throw new Error(`model lane ${name}: unknown model ${model}: add it to services/models/prices.ts`)
        if (lane.images && !price.images) throw new Error(`model lane ${name} sends images, which ${model} does not read`)
    }
    const [first, ...standIns] = models
    if (lane.fallback === false) return [first!]
    return [first!, ...standIns.filter((model) => lane.ceiling === undefined || prices[model]!.output <= lane.ceiling)]
}
