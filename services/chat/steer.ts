// The way forward when a question cannot be answered as asked: which act it might be about, or
// which facts would decide the rest. Pure - the route wires it, the solver's answer supplies it,
// and a steer is always an offer: an option fills the composer or sends a question, and the
// professional's own message is the only input to the next evaluation.

import { relationWords, termText } from "../../core/services/evaluate"
import type { ActRef, Evaluation } from "../../core/services/evaluate"
import type { SteerBlock, SteerOption } from "./blocks"

// An act the window can offer, as the choice needs it: what it is called.
export interface ActChoice {
    act: ActRef
    title: string | null
}

// What would decide the statements the case left undecided: the missing facts as lines, and a
// chip per relation that fills the composer - the professional completes it, so a value is
// theirs to correct, never ours to assume. Nothing is offered when nothing is undecided.
export function factsSteer(evaluation: Evaluation, open: readonly string[] = []): SteerBlock | null {
    if (!evaluation.norms.some((verdict) => verdict.outcome === "unknown")) return null
    const missing = evaluation.missing
    const detail = [...new Set(missing.map((fact) => `${relationWords(fact.atom.relation)} (${fact.atom.args.map(termText).join(", ")})`))]
    const relations = [...new Set([...missing.map((fact) => fact.atom.relation), ...open])]
    const options: SteerOption[] = relations.slice(0, 3).map((relation) => {
        const example = missing.find((fact) => fact.atom.relation === relation)
        const shown = example ? example.atom.args.filter((arg) => arg.kind === "data").map(termText).join(" ") : ""
        return { label: shown ? `${relationWords(relation)} - e.g. ${shown}` : relationWords(relation), fill: `${relationWords(relation)} ` }
    })
    return options.length ? { kind: "steer", reason: "facts", detail, options } : null
}

// Which act the message could be about, when the reading cannot tell: the titles, and a chip
// that re-asks with the chosen act - the extraction re-reads the case from the conversation.
export function actSteer(candidates: readonly ActRef[], acts: readonly ActChoice[]): SteerBlock {
    const options = candidates.slice(0, 3).map((candidate) => {
        const known = acts.find(
            (entry) => entry.act.language === candidate.language && entry.act.number === candidate.number && entry.act.position === candidate.position,
        )
        return {
            label: known?.title ?? `${candidate.language}/${candidate.number}/${candidate.position}`,
            send: `Apply act ${candidate.language}/${candidate.number}/${candidate.position} to my case.`,
        }
    })
    return { kind: "steer", reason: "act", detail: [], options }
}
