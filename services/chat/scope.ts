// What a question is asked under: the sources the professional referenced and the hints they
// gave. Pure and shared - the api reads and applies them (resources/chat.ts,
// services/chat/retrieval.ts), the window composes and shows them (features/chat). The
// professional steers, the system proposes: every value here is theirs, and an answer says back
// the scope it was drawn from (the `scope` block, services/chat/blocks.ts).

// A source the professional referenced: a text of the corpus by its address, and optionally one
// element of its act - an article, by its eId. Title, date and label are the corpus's own words
// for it, looked up by the api, never taken from the client.
export interface Source {
    language: string
    issue: string
    position: number
    eId?: string
    label?: string
    title?: string | null
    date?: string | null
}

// The hints a question is asked under. All optional, all the professional's:
// - widen: with references, also search the corpus after them (the default is the references only);
// - language: the edition to search; type: the kind of text, as the corpus stores it (French words);
// - from / to: the period the texts were published in; asOf: the date the question stands at -
//   nothing published after it is read, and a case without a date of its own is decided at it;
// - note: how to read the question, in their words - guidance to the model, never a source.
export interface Hints {
    widen?: boolean
    language?: "ar" | "fr"
    type?: string
    from?: string
    to?: string
    asOf?: string
    note?: string
}

// Where an answer may draw from: the referenced sources only, those first and then the corpus,
// or the corpus.
export type ScopeMode = "references" | "first" | "corpus"

export const SOURCES_MAX = 12
export const NOTE_CHARS = 500

const DAY = /^\d{4}-\d{2}-\d{2}$/
const EID = /^[A-Za-z][\w.-]{0,119}$/

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const day = (value: unknown): string | undefined => (typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(value)) ? value : undefined)

export const sourceKey = (source: Pick<Source, "language" | "issue" | "position" | "eId">) =>
    `${source.language}/${source.issue}/${source.position}${source.eId ? `#${source.eId}` : ""}`

// The references of a question document, or the reason they cannot be read. Only the address is
// kept: what a source is called is the corpus's to say.
export function readSources(value: unknown): { sources: Source[] } | { reason: string } {
    if (value === undefined || value === null) return { sources: [] }
    if (!Array.isArray(value)) return { reason: "references is a list of { language, issue, position, eId? }." }
    if (value.length > SOURCES_MAX) return { reason: `A question carries at most ${SOURCES_MAX} references; this one carries ${value.length}.` }
    const sources = new Map<string, Source>()
    for (const entry of value) {
        if (!record(entry)) return { reason: "A reference is an object: { language, issue, position, eId? }." }
        const { language, issue, position, eId } = entry
        if (language !== "ar" && language !== "fr") return { reason: 'A reference names its edition: language is "ar" or "fr".' }
        if (typeof issue !== "string" || !issue.trim() || issue.length > 32) return { reason: "A reference names its issue: the issue's number, as the explorer spells it." }
        if (typeof position !== "number" || !Number.isInteger(position) || position < 0) return { reason: "A reference names its text: position is the text's place in the issue." }
        if (eId !== undefined && eId !== null && (typeof eId !== "string" || !EID.test(eId))) return { reason: "A reference's eId names one element of the act, e.g. art_3." }
        const source: Source = { language, issue: issue.trim(), position, ...(typeof eId === "string" ? { eId } : {}) }
        sources.set(sourceKey(source), source)
    }
    return { sources: [...sources.values()] }
}

// The hints of a question document or a dossier, or the reason they cannot be read. Unknown
// names are refused, not ignored: a hint the professional gave and nothing applied would be a
// silent lie about the answer's scope.
export function readHints(value: unknown): { hints: Hints } | { reason: string } {
    if (value === undefined || value === null) return { hints: {} }
    if (!record(value)) return { reason: "hints is an object: { widen, language, type, from, to, asOf, note }." }
    const unknown = Object.keys(value).find((name) => !["widen", "language", "type", "from", "to", "asOf", "note"].includes(name))
    if (unknown) return { reason: `Unknown hint "${unknown}"; the hints are widen, language, type, from, to, asOf and note.` }
    const hints: Hints = {}
    const given = (name: string) => value[name] !== undefined && value[name] !== null && value[name] !== ""
    if (given("widen")) {
        if (typeof value.widen !== "boolean") return { reason: "The widen hint is true or false." }
        if (value.widen) hints.widen = true
    }
    if (given("language")) {
        if (value.language !== "ar" && value.language !== "fr") return { reason: 'The language hint is "ar" or "fr".' }
        hints.language = value.language
    }
    if (given("type")) {
        if (typeof value.type !== "string" || value.type.length > 64) return { reason: "The type hint is a kind of text, as the corpus names it (e.g. dahir, décret)." }
        hints.type = value.type.trim()
    }
    for (const name of ["from", "to", "asOf"] as const) {
        if (!given(name)) continue
        const read = day(value[name])
        if (!read) return { reason: `The ${name} hint is a date: yyyy-mm-dd.` }
        hints[name] = read
    }
    if (hints.from && hints.to && hints.from > hints.to) return { reason: "The period's from is after its to." }
    if (given("note")) {
        if (typeof value.note !== "string") return { reason: "The note hint is text." }
        const note = value.note.trim()
        if (note.length > NOTE_CHARS) return { reason: `The note hint carries at most ${NOTE_CHARS} characters; this one carries ${note.length}.` }
        if (note) hints.note = note
    }
    return { hints }
}

// Stored hints come back from our own writer: read leniently, an unreadable value is no hints.
export function storedHints(value: unknown): Hints {
    const read = readHints(value)
    return "hints" in read ? read.hints : {}
}

// Where the answer may draw from, given what the question carries.
export function scopeMode(sources: readonly Source[], hints: Hints): ScopeMode {
    if (sources.length === 0) return "corpus"
    return hints.widen ? "first" : "references"
}

// The last day a text may have been published on to be read: the period's end and the date the
// question stands at, whichever comes first.
export function latest(hints: Hints): string | undefined {
    if (hints.to && hints.asOf) return hints.to < hints.asOf ? hints.to : hints.asOf
    return hints.to ?? hints.asOf
}

// Whether a question carries any scope worth saying back.
export function scoped(sources: readonly Source[], hints: Hints): boolean {
    return sources.length > 0 || Object.keys(hints).some((name) => name !== "widen")
}

export function sourceText(source: Source): string {
    const name = source.title ?? `text ${source.position} of issue ${source.issue} (${source.language})`
    const element = source.label ?? source.eId
    return element ? `${name} — ${element}` : name
}

// The scope in English words: what the block flattens to (blocksText).
export function scopeText(mode: ScopeMode, sources: readonly Source[], hints: Hints): string {
    const lines: string[] = []
    if (mode === "references") lines.push("Scope: only the referenced sources.")
    else if (mode === "first") lines.push("Scope: the referenced sources first, then the corpus.")
    else lines.push("Scope: the corpus.")
    for (const source of sources) lines.push(`  ${sourceText(source)}`)
    const said: string[] = []
    if (hints.language) said.push(`edition ${hints.language}`)
    if (hints.type) said.push(`type ${hints.type}`)
    if (hints.from || hints.to) said.push(`published ${hints.from ? `from ${hints.from}` : ""}${hints.from && hints.to ? " " : ""}${hints.to ? `to ${hints.to}` : ""}`)
    if (hints.asOf) said.push(`as of ${hints.asOf}`)
    if (said.length) lines.push(`  hints: ${said.join("; ")}`)
    if (hints.note) lines.push(`  note: ${hints.note}`)
    return lines.join("\n")
}
