// A LegalRuleML companion read in the browser (DOMParser): the statements, grouped by the provision
// they interpret — LegalSources' `sameAs` …#art_N, through the Associations that join a source to
// the statement it applies — each with its deontic modality, its bearer, its conditions (`if`) and
// its consequence (`then`). The parts the reading does not know stay as their source (`raw`), so
// nothing is dropped and nothing is guessed. Names are compared by local name: the prefixes are
// the document's own.

export type Modality = "Obligation" | "Permission" | "Prohibition";
const MODALITIES: readonly string[] = ["Obligation", "Permission", "Prohibition"];

// `text`: an individual or datum written as content, not as an IRI (`<Ind>n.k 229+007</Ind>`, `<Data>`).
export type Term = { kind: "ind"; iri: string } | { kind: "var"; name: string } | { kind: "text"; value: string } | { kind: "raw"; xml: string };

export type Formula =
    | { kind: "atom"; relation: string; args: Term[] }
    | { kind: "all" | "any"; items: Formula[] }
    | { kind: "not"; item: Formula }
    | { kind: "raw"; name: string; xml: string };

export interface Bearer {
    iri: string | null;
    variable: string | null;
}

export interface Statement {
    key: string | null;
    // The element's own name: PrescriptiveStatement, ConstitutiveStatement, PenaltyStatement…
    type: string;
    modality: Modality | null;
    // The modalities the associations apply to it, when the statement itself states none.
    applied: string[];
    bearers: Bearer[];
    conditions: Formula[];
    consequence: Formula | null;
    // The XML comment before the statement: its caption.
    caption: string | null;
    override: { over: string; under: string } | null;
    // The penalty a reparation applies, and the statement it is for.
    reparation: { penalty: string | null; target: string | null } | null;
    // The statement's own XML, for the parts that could not be read.
    xml: string;
    understood: boolean;
}

export interface Group {
    // The eId of the provision (`art_3`, `att_1__art_1`), null for statements no source holds.
    id: string | null;
    // The provision's full IRI, as the document gives it.
    source: string | null;
    statements: Statement[];
}

export interface Companion {
    groups: Group[];
    statements: number;
}

const name = (node: Node): string => (node as Element).localName ?? "";
const elements = (parent: Element): Element[] => [...parent.children];
const first = (parent: Element, local: string): Element | null => elements(parent).find((child) => name(child) === local) ?? null;
const all = (parent: Element, local: string): Element[] => elements(parent).filter((child) => name(child) === local);
const serialize = (element: Element): string => new XMLSerializer().serializeToString(element);
const key = (element: Element | null): string | null => element?.getAttribute("key") ?? null;
const reference = (value: string | null): string | null => value?.replace(/^#/, "") ?? null;
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

function term(element: Element): Term {
    if (name(element) === "Ind" && element.getAttribute("iri")) return { kind: "ind", iri: element.getAttribute("iri")! };
    if (name(element) === "Var") return { kind: "var", name: clean(element.textContent ?? "") };
    if ((name(element) === "Ind" || name(element) === "Data") && elements(element).length === 0 && clean(element.textContent ?? ""))
        return { kind: "text", value: clean(element.textContent ?? "") };
    return { kind: "raw", xml: serialize(element) };
}

// A formula, or what stands for one: `formula` wrappers are opened, and what is not known stays raw.
export function formula(element: Element): Formula {
    switch (name(element)) {
        case "formula":
        case "strong":
        case "weak": {
            const inner = elements(element);
            return inner.length === 1 ? formula(inner[0]!) : { kind: "all", items: inner.map(formula) };
        }
        case "Atom": {
            // The relation by IRI, or written as content (`<Rel>mansukh</Rel>`).
            const rel = first(first(element, "op") ?? element, "Rel");
            const relation = rel?.getAttribute("iri") || (rel && elements(rel).length === 0 ? clean(rel.textContent ?? "") : "");
            if (!relation) return { kind: "raw", name: "Atom", xml: serialize(element) };
            const args = all(element, "arg")
                .sort((a, b) => Number(a.getAttribute("index") ?? 0) - Number(b.getAttribute("index") ?? 0))
                .map((argument) => {
                    const inner = elements(argument)[0];
                    return inner ? term(inner) : ({ kind: "raw", xml: serialize(argument) } as Term);
                });
            return { kind: "atom", relation, args };
        }
        case "And":
            return { kind: "all", items: elements(element).map(formula) };
        case "Or":
            return { kind: "any", items: elements(element).map(formula) };
        case "Neg": {
            const inner = elements(element);
            return inner.length === 1 ? { kind: "not", item: formula(inner[0]!) } : { kind: "raw", name: "Neg", xml: serialize(element) };
        }
        default:
            return { kind: "raw", name: name(element), xml: serialize(element) };
    }
}

// Whether a formula was read whole: no raw part anywhere in it.
export function whole(value: Formula): boolean {
    if (value.kind === "raw") return false;
    if (value.kind === "all" || value.kind === "any") return value.items.every(whole);
    if (value.kind === "not") return whole(value.item);
    if (value.kind !== "atom") return false;
    return value.args.every((argument) => argument.kind !== "raw");
}

// The comment just before an element (whitespace between them ignored).
function caption(element: Element): string | null {
    for (let node = element.previousSibling; node; node = node.previousSibling) {
        if (node.nodeType === Node.COMMENT_NODE) return clean(node.textContent ?? "") || null;
        if (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? "").trim()) continue;
        return null;
    }
    return null;
}

function bearers(slots: Element[]): Bearer[] {
    const found: Bearer[] = [];
    for (const slot of slots) {
        const holder = first(slot, "Bearer");
        if (!holder) continue;
        const variable = first(slot, "Var");
        const individual = first(slot, "Ind");
        found.push({
            iri: holder.getAttribute("iri") ?? individual?.getAttribute("iri") ?? null,
            variable: variable ? clean(variable.textContent ?? "") : null,
        });
    }
    return found;
}

function statement(element: Element, applied: string[], text: string | null): Statement {
    const type = name(element);
    const result: Statement = {
        key: key(element),
        type,
        modality: null,
        applied,
        bearers: [],
        conditions: [],
        consequence: null,
        caption: text,
        override: null,
        reparation: null,
        xml: serialize(element),
        understood: false,
    };
    const template = first(element, "hasTemplate");
    const body = template ? elements(template)[0] : undefined;
    if (!template || !body) return result;
    result.caption ??= caption(body);

    if (name(body) === "Override") {
        const [over, under] = [reference(body.getAttribute("over")), reference(body.getAttribute("under"))];
        if (over && under) {
            result.override = { over, under };
            result.understood = true;
        }
        return result;
    }
    if (name(body) === "Reparation") {
        result.reparation = {
            penalty: reference(first(body, "appliesPenalty")?.getAttribute("keyref") ?? null),
            target: reference(first(body, "toPrescriptiveStatement")?.getAttribute("keyref") ?? null),
        };
        result.understood = result.reparation.penalty !== null;
        return result;
    }

    // A rule (if/then), or a template that is the deontic statement itself (a penalty).
    let consequence: Element | undefined;
    if (name(body) === "Rule") {
        const condition = first(body, "if");
        result.conditions = condition ? elements(condition).flatMap((inner) => (name(inner) === "And" ? elements(inner).map(formula) : [formula(inner)])) : [];
        consequence = first(body, "then") ? elements(first(body, "then")!)[0] : undefined;
    } else {
        consequence = body;
    }
    if (!consequence) return result;

    if (MODALITIES.includes(name(consequence))) {
        result.modality = name(consequence) as Modality;
        result.bearers = bearers(all(consequence, "slot"));
        const content = first(consequence, "formula");
        result.consequence = content ? formula(content) : null;
    } else {
        result.consequence = formula(consequence);
    }
    result.understood = result.consequence !== null && whole(result.consequence) && result.conditions.every(whole);
    return result;
}

export function parse(xml: string): Companion {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    const root = document.documentElement;
    if (document.querySelector("parsererror") || name(root) !== "LegalRuleML") throw new Error("not LegalRuleML");

    // LegalSource key -> eId and IRI of the provision.
    const sources = new Map<string, { id: string; iri: string }>();
    for (const source of root.getElementsByTagNameNS("*", "LegalSource")) {
        const iri = source.getAttribute("sameAs");
        const sourceKey = key(source);
        if (iri && sourceKey) sources.set(sourceKey, { id: decodeURIComponent(iri.split("#")[1] ?? iri), iri });
    }
    // statement key -> the provisions that hold it, and the modalities applied to it.
    const holders = new Map<string, string[]>();
    const applied = new Map<string, string[]>();
    for (const association of root.getElementsByTagNameNS("*", "Association")) {
        const target = reference(first(association, "toTarget")?.getAttribute("keyref") ?? null);
        const source = reference(first(association, "appliesSource")?.getAttribute("keyref") ?? null);
        const modality = first(association, "appliesModality")?.getAttribute("iri")?.split("#").pop();
        if (!target) continue;
        if (source) holders.set(target, [...(holders.get(target) ?? []), source]);
        if (modality) applied.set(target, [...(applied.get(target) ?? []), modality]);
    }

    const statements: Statement[] = [];
    for (const holder of root.getElementsByTagNameNS("*", "hasStatement")) {
        const element = elements(holder)[0];
        if (!element) continue;
        const own = key(element);
        statements.push(statement(element, own ? (applied.get(own) ?? []) : [], caption(holder)));
    }

    // A reparation belongs where the statement it is for does; an override where the one it
    // prevails over does. They carry no source of their own.
    const byKey = new Map(statements.flatMap((item) => (item.key ? [[item.key, item] as const] : [])));
    const placement = (item: Statement): string[] => {
        const own = item.key ? holders.get(item.key) : undefined;
        if (own?.length) return own;
        const other = item.reparation?.target ?? item.override?.over;
        const there = other ? byKey.get(other) : undefined;
        return there?.key ? (holders.get(there.key) ?? []) : [];
    };

    const groups: Group[] = [];
    const index = new Map<string, Group>();
    const order = [...sources.keys()];
    for (const item of statements) {
        const keys = [...new Set(placement(item))].filter((sourceKey) => sources.has(sourceKey));
        if (keys.length === 0) keys.push("");
        for (const sourceKey of keys) {
            let group = index.get(sourceKey);
            if (!group) {
                const source = sources.get(sourceKey);
                group = { id: source?.id ?? null, source: source?.iri ?? null, statements: [] };
                index.set(sourceKey, group);
                groups.push(group);
            }
            group.statements.push(item);
        }
    }
    // The provisions in the document's own order, what no provision holds last.
    groups.sort((a, b) => {
        const [x, y] = [[...index].find(([, group]) => group === a)![0], [...index].find(([, group]) => group === b)![0]];
        if (!x || !y) return x ? -1 : y ? 1 : 0;
        return order.indexOf(x) - order.indexOf(y);
    });
    return { groups, statements: statements.length };
}
