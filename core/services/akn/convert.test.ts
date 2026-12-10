// The conversion's own molecules: the prompts (the adapted guide, the examples, the retry's
// findings), the answer's document, and the verdict — what the enricher sends and stores, tested on
// digits.solutions' worked pair. The gate itself is akn's index tests; the store and the queue are
// the enricher's, behind their own runs.
//
//   bun test services/akn
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { judge, maxTokens, request, systemPrompt, userPrompt, xmlOf, type Meta } from "./convert"

const pair = (() => {
    const dir = path.join(import.meta.dir, "examples")
    return {
        source: readFileSync(path.join(dir, "7082-2.txt"), "utf8"),
        document: readFileSync(path.join(dir, "7082-2.xml"), "utf8"),
    }
})()

const meta: Meta = {
    position: 2,
    issue: "7082",
    issueDate: "2024-11-11",
    type: "decision",
    issuer: "رئيس الحكومة",
    number: "2.24.396",
    date: "2024-10-15",
    hijriDate: "12 ربيع الأول 1446",
    title: "قرار لرئيس الحكومة رقم 2.24.396",
    pageStart: 1816,
    pageEnd: 1817,
    pdfPages: [45, 46],
    today: "2026-12-01",
}

test("system prompt: the adapted guide, the worked pairs, and no Check section", () => {
    const system = systemPrompt()
    // The rules before the examples are journal's; the examples after them are digits' pairs,
    // authored under the unadapted guide, as the answer-format line tells the model.
    const rules = system.slice(0, system.indexOf("Example:"))
    expect(rules).not.toContain("#digits")
    expect(rules).toContain('#journal"')
    // digits' pairs travel with the guide verbatim — their own identity included.
    expect(system.slice(system.indexOf("Example:")).includes('source="#digits"')).toBe(true)
    expect(system).toContain("<source>\n")
    // The publication rule of the guide. 
    expect(rules).toContain('**Publication:** `<publication date="<issue date>" name="الجريدة الرسمية"')
    expect(system).toContain("no explanation, no code fence")
    // The Check section is the pipeline's, not the model's.
    expect(system).not.toContain("## Check")
})

test("user prompt: the index metadata, the source, and the findings when a conversion failed", () => {
    const plain = userPrompt(meta, pair.source)
    expect(plain).toContain('"id": "7082#2"')
    expect(plain).toContain('"issue_date": "2024-11-11"')
    expect(plain).toContain('"pdf_pages": "45..46"')
    expect(plain).toContain('"today": "2026-12-01"')
    expect(plain).toContain(`\n<source>\n${pair.source}\n</source>`)
    expect(plain).not.toContain("failed the automatic check")

    const retry = userPrompt(meta, pair.source, "schema valid, fidelity 97.5% of source words kept, 99.9% of document words from the source")
    expect(retry).toContain("A previous conversion of this text failed the automatic check: schema valid, fidelity 97.5%")
    expect(retry).toContain("Avoid that: keep every source word, in order, and add none.")
})

test("request: purpose akn, the subject the queue names, max tokens by the body's size", () => {
    const built = request("claude-sonnet-5-5", "ar/7082#2", meta, pair.source)
    expect(built.purpose).toBe("akn")
    expect(built.subject).toBe("ar/7082#2")
    expect(built.model).toBe("claude-sonnet-5-5")
    expect(built.system).toBe(systemPrompt())
    expect(built.prompt).toBe(userPrompt(meta, pair.source))
    expect(built.maxTokens).toBe(built.model.startsWith("claude") ? maxTokens(pair.source.length) : Math.min(128_000, Math.max(32_000, pair.source.length * 2)))
    // Savant reasons before it answers, so it gets the reasoning floor and effort dial too (its
    // 16k cap was cutting half its answers before they left the reasoning).
    const savant = request("subq-savant-1.4", "ar/7082#2", meta, pair.source)
    expect(savant.maxTokens).toBe(Math.min(128_000, Math.max(32_000, pair.source.length * 2)))
    expect(savant.parameters).toEqual({ reasoning_effort: "medium" })
    expect(built.parameters).toEqual({ output_config: { effort: "medium" } })
    // The retry differs from the first attempt only by its model and its findings — a new cache
    // key, the same metadata.
    const retry = request("claude-opus-5-5", "ar/7082#2", meta, pair.source, "the findings")
    expect(retry.system).toBe(built.system)
    expect(retry.maxTokens).toBe(built.maxTokens)
    expect(retry.prompt).not.toBe(built.prompt)

    expect(maxTokens(100)).toBe(16_000)
    expect(maxTokens(50_000)).toBe(100_000)
    expect(maxTokens(500_000)).toBe(128_000)
})

test("xmlOf: the document out of a fenced answer, and none out of an explanation", () => {
    const answer = `Here is the act:\n\`\`\`xml\n${pair.document}\`\`\`\ndone.`
    expect(xmlOf(answer)).toBe(pair.document.endsWith("\n") ? pair.document : pair.document + "\n")
    expect(xmlOf(pair.document)).toBe(pair.document.indexOf("<?xml") === 0 ? pair.document : pair.document + "\n")
    expect(xmlOf("the draft lost its closing tag: <akomaNtoso> ... ")).toBeNull()
    expect(xmlOf("")).toBeNull()
})

test("judge: digits' worked pair passes the gate; a reworded one fails it with findings", () => {
    const verdict = judge(pair.source, pair.document)
    expect(verdict.ok).toBe(true)
    expect(verdict.findings).toContain("schema valid")
    expect(verdict.check.fidelity).toBeGreaterThanOrEqual(98)

    // The fidelity gate on its own: same document, a truncated source.
    const excerpt = pair.source.split("\n").slice(0, Math.floor(pair.source.split("\n").length / 4)).join("\n")
    const failing = judge(excerpt, pair.document)
    expect(failing.ok).toBe(false)
    expect(failing.findings).toMatch(/fidelity \d+(\.\d+)?% of source words kept/)
    expect(failing.findings).toMatch(/\d+(\.\d+)?% of document words from the source/)
    expect(failing.check.valid).toBe(verdict.check.valid)

    expect(judge(pair.source, null).ok).toBe(false)
    expect(judge(pair.source, null).findings).toContain("no akomaNtoso document in the answer")
})
