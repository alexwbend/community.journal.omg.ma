// The conversion itself: the request the enricher sends, and the answer's document — the
// LegalRuleML twin of services/akn/convert. The system prompt distills the conversion
// conventions from the OASIS specimens the service ships (rules/examples: all four validate
// against the shipped schema): sources anchor the act's own eIds, the deontic modalities are
// LegalRuleML's own terms, statements are the ruleml Rule templates with if/then, and every
// statement is tied to its sources by an Association — the reading the gate can then verify
// mechanically (services/rules: the schema, the grounding, the confinement).
import { readFileSync } from "node:fs"
import path from "node:path"
import type { ModelRequest } from "../models/provider"
// The provider-aware reasoning floor: thinking takes the output tokens too.
import { requestTokens } from "../akn/convert"

const DIRECTORY = import.meta.dirname

// The conversion guide, as a file (same platform as the Akoma Ntoso prompt: markdown the
// editor keeps readable, runtime-loaded, ships with the image — and free of the code-fence
// escaping a template literal would demand).
const GUIDE = readFileSync(path.join(DIRECTORY, "prompt.md"), "utf8").trimEnd()

// Two worked pairs, as OASIS published them (both validate against the schema shipped beside
// this file): the deontic core (obligation with reparation) and the defeasible core (overrides,
// exceptions). Their vocabularies are example-space; the Rules above stipulate ours.
const EXAMPLES = ["ex3-deontic", "ex8-defeasible"]
    .map((name) => {
        const document = readFileSync(path.join(DIRECTORY, "examples", `${name}-normal.lrml`), "utf8")
        const caption = name === "ex3-deontic" ? "obligations with reparation" : "overrides and exceptions: the defeasible core"
        return `Example: ${caption} (as OASIS published it; its own example vocabularies)\n<document>\n${document}\n</document>`
    })
    .join("\n\n")

export function systemPrompt(): string {
    return (
        GUIDE +
        "\n\n" +
        EXAMPLES +
        "\n\nLike the examples', your answer's shape is the normal serialization; unlike them, its sources anchor the present act's real eIds and its modalities name the specification's terms. Answer with the XML document only, from <?xml or <lrml:LegalRuleML to </lrml:LegalRuleML>: no explanation, no code fence."
    )
}

export interface ActMeta {
    language: string
    issue: string
    position: number
    type: string
    textNumber: string | null
    title: string | null
    date: string | null
    issueDate: string | null
}

export function userPrompt(meta: ActMeta, act: string): string {
    // The act's own URI, as its FRBRWork names it: the base every local citation resolves
    // against (the gate's specimens teach it, and the schema demands absolute IRIs).
    const work = act.match(/<FRBRWork>[\s\S]*?<FRBRthis value="([^"]+)"/)?.[1]?.replace(/\/!main$/, "")
    const row = {
        id: `${meta.language}/${meta.issue}#${meta.position}`,
        issue: meta.issue,
        issue_date: meta.issueDate,
        type: meta.type,
        number: meta.textNumber,
        date: meta.date,
        title: meta.title,
        // The act names itself relatively; the IRIs the companion cites must be absolute.
        act_uri: work ? `http://journal.omg.ma${work}` : null,
    }
    // The act itself, whole: the provisions and their eIds are what the sources anchor.
    return "Index metadata:\n" + JSON.stringify(row, null, 1) + "\n\nThe act:\n<act>\n" + act + "\n</act>"
}

export function request(model: string, subject: string, meta: ActMeta, act: string, findings?: string): ModelRequest {
    return {
        purpose: "rules",
        subject,
        model,
        system: systemPrompt(),
        prompt: findings ? userPrompt(meta, act) + `\n\nA previous conversion of this act failed the automatic check: ${findings}\nAvoid that.` : userPrompt(meta, act),
        maxTokens: requestTokens(model, act.length),
        // A companion's thinking is worth its markup, not its minutes: the reasoning models
        // answer inside the budget at low effort (the medium one thinks the whole 32k away).
        parameters: (model.startsWith("z-ai") || model.startsWith("Aleph-Alpha") || model.startsWith("baai")) ? { reasoning_effort: "low" } : { output_config: { effort: "medium" } },
    }
}

// The LegalRuleML document in a model's answer: code fences dropped, cut from the declaration or
// the root element to the closing tag. No document: null — the gate's answer for it.
export function xmlOf(answer: string): string | null {
    let text = answer.trim()
    text = text.replace(/^```(?:xml)?\s*/, "").replace(/\s*```$/, "")
    const starts = [text.indexOf("<?xml"), text.indexOf("<lrml:LegalRuleML")].filter((at) => at >= 0)
    const end = text.lastIndexOf("</lrml:LegalRuleML>")
    if (!starts.length || end < 0) return null
    return text.slice(Math.min(...starts), end + "</lrml:LegalRuleML>".length) + "\n"
}
