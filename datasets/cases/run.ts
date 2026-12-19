// A case session on SubQ Savant, run raw: the whole case file (by phase) plus the laws, read whole, in one
// request; the question asked; the answer, the usage and a mechanical check of every quote saved.
// Usage: bun case-run.ts <case dir> <upto phase: opening|turn-N> <question id> "<question>" <out.json>
import pages from "../../core/services/pages"
import db from "../../core/services/database"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [dir, upto, qid, question, out] = process.argv.slice(2) as [string, string, string, string, string]
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))
const docs: any[] = manifest.documents
const order = (phase: string) => (phase === "opening" ? 0 : Number(phase.split("-")[1]))
const limit = order(upto)
const included = docs.filter((d) => order(d.phase) <= limit)

// The laws: their bodies from the corpus API, or the Code du travail rebuilt from the cached page reads.
async function body(id: string): Promise<string> {
    const r = await fetch(`https://api.journal.omg.ma/texts/${id}/body.txt`)
    return r.ok ? await r.text() : ""
}
async function codeDuTravail(): Promise<string> {
    const served = await body("ar/5167/1")
    if (served.trim().length > 1000) return served
    const read = await pages.readRange("ar", "5167", 3, 170, { vision: false })
    return read.map((p) => (p.source === "none" ? `[page ${p.index}: not read]` : p.lines.map((l: any) => l.text).join("\n"))).join("\n")
}
const laws = [
    { title: "Code du travail — loi n° 65-99 (dahir n° 1-03-194), Bulletin officiel ar/5167", text: await codeDuTravail() },
    { title: "Régime de sécurité sociale — dahir portant loi n° 1-72-184, Bulletin officiel ar/3121", text: await body("ar/3121/2") },
]
await db.$disconnect()

const parts: string[] = []
for (const law of laws) parts.push(`=== LAW: ${law.title} ===\n${law.text}`)
for (const d of included) parts.push(`=== DOCUMENT: ${d.path} | ${d.title} | ${d.date} | ${d.kind} ===\n${readFileSync(join(dir, d.path), "utf8")}`)
const context = parts.join("\n\n")

const system = `You are a Moroccan labour-law assistant working for counsel in a case session. The context holds the whole case file and the full text of the laws, read whole. Rules:
- Ground every finding in the file: cite each document by its path, and quote the exact words or record line you rely on in double quotes, verbatim.
- Cite legal provisions only from the law texts given, by article number as printed there, quoting the article's words. Never cite an article from memory.
- Say what is undecided and what would decide it. Answer in English; keep quotes in their original language.`

const started = Date.now()
const keys = (process.env.SUBQ_API_KEYS || process.env.SUBQ_API_KEY || "").split(",").filter(Boolean)
const response = await fetch("https://api.subq.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${keys[0]}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "subq-savant-1.4", max_tokens: Number(process.env.MAX_TOKENS || 16000), stream: true, stream_options: { include_usage: true }, messages: [{ role: "system", content: system }, { role: "user", content: `${context}\n\n=== QUESTION ===\n${question}` }] }),
})
// Streamed, so a long answer keeps the connection alive.
const reply: any = {}
let answer = ""
if (!response.ok || !response.body) Object.assign(reply, await response.json().catch(() => ({ error: { message: `HTTP ${response.status}` } })))
else {
    const decoder = new TextDecoder()
    let buffer = ""
    for await (const chunk of response.body as any) {
        buffer += decoder.decode(chunk, { stream: true })
        let at
        while ((at = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, at).trim()
            buffer = buffer.slice(at + 1)
            if (!line.startsWith("data:") || line === "data: [DONE]") continue
            try {
                const event = JSON.parse(line.slice(5))
                if (event.error) reply.error = event.error
                if (event.usage) reply.usage = event.usage
                answer += event.choices?.[0]?.delta?.content ?? ""
            } catch {}
        }
    }
}
// Quotes checked verbatim, after normalising typography only: apostrophes, quote marks, dashes, spaces.
// A quote elided with "…" or "..." is found when every fragment of 8+ characters is found.
const squash = (s: string) => s.replace(/[’‘ʼ]/g, "'").replace(/[“”«»]/g, '"').replace(/[‐‑–—]/g, "-").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim()
const haystack = squash(context)
const quotes = [...answer.matchAll(/"([^"\n]{12,600})"|“([^”\n]{12,600})”|«\s?([^»\n]{12,600})\s?»/g)].map((m) => squash(m[1] ?? m[2] ?? m[3] ?? ""))
const fragments = (q: string) => q.split(/…|\.\.\./).map((f) => f.trim()).filter((f) => f.length >= 8)
const checked = quotes.map((q) => ({ quote: q, found: fragments(q).length > 0 && fragments(q).every((f) => haystack.includes(f)) }))
writeFileSync(out, JSON.stringify({
    qid, question, upto, documents: included.length, chars: context.length, laws: laws.map((l) => ({ title: l.title, chars: l.text.length })),
    usage: reply.usage ?? null, error: reply.error ?? reply.detail ?? null, seconds: Math.round((Date.now() - started) / 1000), answer, quotes: checked,
}, null, 2))
console.log(`${qid}: ${included.length} documents, ${context.length} chars, usage ${JSON.stringify(reply.usage)}, ${checked.filter((c) => c.found).length}/${checked.length} quotes found, ${Math.round((Date.now() - started) / 1000)} s`)
