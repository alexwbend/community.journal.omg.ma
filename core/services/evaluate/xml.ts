// A small, strict XML reader for the documents this pipeline already owns: LegalRuleML
// companions are schema-validated before they reach the evaluator, so the parser handles the
// well-formed subset they use (elements, attributes, text, comments, CDATA, processing
// instructions) and refuses the rest loudly. No namespaces are resolved: names keep their
// prefixes, and the helpers compare local names, which is all the IR needs.
//
// Pure: a string in, a tree out.

export interface Element {
    name: string // the qualified name as written: lrml:LegalRuleML, ruleml:Atom
    attributes: Record<string, string>
    children: (Element | string)[]
}

// The local name of a qualified name: lrml:LegalRuleML → LegalRuleML.
export function localName(name: string): string {
    return name.slice(name.lastIndexOf(":") + 1)
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

function decode(text: string): string {
    return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, entity: string) => {
        if (entity.startsWith("#x")) return String.fromCodePoint(parseInt(entity.slice(2), 16))
        if (entity.startsWith("#")) return String.fromCodePoint(parseInt(entity.slice(1), 10))
        return ENTITIES[entity] ?? whole
    })
}

// The index of the > that closes a tag, skipping quoted attribute values.
function tagEnd(xml: string, from: number): number {
    let quote: string | null = null
    for (let at = from; at < xml.length; at++) {
        const char = xml[at]!
        if (quote) {
            if (char === quote) quote = null
        } else if (char === '"' || char === "'") quote = char
        else if (char === ">") return at
    }
    throw new Error(`unterminated tag at ${from}`)
}

export function parse(xml: string): Element {
    const root: Element = { name: "#document", attributes: {}, children: [] }
    const stack: Element[] = [root]
    const top = (): Element => stack[stack.length - 1]!
    let at = 0

    while (at < xml.length) {
        const open = xml.indexOf("<", at)
        if (open < 0) {
            pushText(top(), xml.slice(at))
            break
        }
        if (open > at) pushText(top(), xml.slice(at, open))

        if (xml.startsWith("<!--", open)) {
            const end = xml.indexOf("-->", open + 4)
            if (end < 0) throw new Error("unterminated comment")
            at = end + 3
        } else if (xml.startsWith("<![CDATA[", open)) {
            const end = xml.indexOf("]]>", open + 9)
            if (end < 0) throw new Error("unterminated CDATA")
            top().children.push(xml.slice(open + 9, end))
            at = end + 3
        } else if (xml.startsWith("<?", open)) {
            const end = xml.indexOf("?>", open + 2)
            if (end < 0) throw new Error("unterminated processing instruction")
            at = end + 2
        } else if (xml.startsWith("<!", open)) {
            at = tagEnd(xml, open + 2) + 1
        } else if (xml.startsWith("</", open)) {
            const end = tagEnd(xml, open + 2)
            const name = xml.slice(open + 2, end).trim()
            if (top().name !== name) throw new Error(`closing ${name} inside ${top().name}`)
            stack.pop()
            at = end + 1
        } else {
            const end = tagEnd(xml, open + 1)
            const body = xml.slice(open + 1, end)
            const selfClosing = body.trimEnd().endsWith("/")
            const inner = selfClosing ? body.trimEnd().slice(0, -1) : body
            const match = inner.match(/^\s*([\w:.-]+)([\s\S]*)$/)
            if (!match) throw new Error(`bad tag <${body}>`)
            const element: Element = { name: match[1]!, attributes: attributesOf(match[2]!), children: [] }
            top().children.push(element)
            if (!selfClosing) stack.push(element)
            at = end + 1
        }
    }

    if (stack.length !== 1) throw new Error(`unclosed ${top().name}`)
    return root
}

function pushText(element: Element, text: string): void {
    if (text.trim()) element.children.push(decode(text))
}

function attributesOf(body: string): Record<string, string> {
    const attributes: Record<string, string> = {}
    for (const match of body.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes[match[1]!] = decode(match[2] ?? match[3] ?? "")
    }
    return attributes
}

export function isElement(part: Element | string): part is Element {
    return typeof part !== "string"
}

export function elementChildren(element: Element): Element[] {
    return element.children.filter(isElement)
}

// The first child with this local name.
export function child(element: Element, name: string): Element | undefined {
    return elementChildren(element).find((candidate) => localName(candidate.name) === name)
}

// Every descendant with this local name, in document order (the element itself excluded).
export function descendants(element: Element, name: string): Element[] {
    const found: Element[] = []
    const walk = (node: Element): void => {
        for (const part of elementChildren(node)) {
            if (localName(part.name) === name) found.push(part)
            walk(part)
        }
    }
    walk(element)
    return found
}

// An attribute by exact qualified name, else by local name (xsi:type as `type`).
export function attribute(element: Element, name: string): string | undefined {
    if (element.attributes[name] !== undefined) return element.attributes[name]
    for (const [key, value] of Object.entries(element.attributes)) {
        if (localName(key) === name) return value
    }
    return undefined
}

// The element's text, trimmed, descendants included.
export function textOf(element: Element): string {
    return element.children.map((part) => (typeof part === "string" ? part : textOf(part))).join("").trim()
}
