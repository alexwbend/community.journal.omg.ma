// What an act's references (`<a class="akn-ref" href="/akn/ma/act/loi/50-25">`) point at. The
// address is a work IRI without its date, and the API lists works by type, name and actor but has
// no filter by number: so a reference is resolved lazily — when it is hovered, focused or clicked,
// never for the whole document at once — by reading the works of its type and name (each page is
// cached for the hour) and matching the number. A kind too large to read on a hover (dahirs,
// decrees, orders: tens of thousands of works) stays unresolved rather than guessed, and so does a
// reference several works answer: no link is made that might not open.
import type { QueryClient } from "@tanstack/react-query";
import { API } from "../../services/api";

export interface Reference {
    type: string;
    name: string;
    actor: string | null;
    date: string | null;
    number: string;
}

// What a reference came to: one work (and the text that reads it, when one is derived), nothing,
// several, or a kind this client cannot search.
export type Resolution =
    | { status: "work"; iri: string; text: { language: string; issue: string; position: string } | null }
    | { status: "none" }
    | { status: "ambiguous"; count: number }
    | { status: "unsearchable" };

const DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const PAGE = 100;
// What a hover may read: 20 pages of 100 works.
const LIMIT = 20;
const HOUR = 60 * 60 * 1000;

// /akn/ma/<type>/<name>/[<actor>/][<date>/]<number>
export function parseReference(href: string): Reference | null {
    const segments = href.replace(/[?#].*$/, "").split("/").filter(Boolean);
    if (segments[0] !== "akn" || segments[1] !== "ma" || segments.length < 5) return null;
    const [, , type, name, ...rest] = segments;
    const number = rest.pop();
    if (!type || !name || !number || rest.length > 2) return null;
    let date: string | null = null;
    let actor: string | null = null;
    for (const segment of rest) {
        if (DATE.test(segment) && !date) date = segment;
        else if (!actor) actor = segment;
        else return null;
    }
    return { type, name, actor, date, number };
}

const normal = (value: string) => value.replace(/[.\s]+/g, "-").toLowerCase();

async function get<T>(path: string, parameters: Record<string, string> = {}): Promise<T | null> {
    const url = new URL(path, API);
    url.search = new URLSearchParams(parameters).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    if (response.status === 404 || response.status === 400) return null;
    if (!response.ok) throw new Error(`${response.status}`);
    return response.json();
}

interface Work {
    id: string;
    attributes: { number: string; date: string | null };
}
interface Listing {
    meta: { total: number };
    data: Work[];
}

function list(client: QueryClient, reference: Reference, page: number): Promise<Listing | null> {
    const parameters = {
        "filter[type]": reference.type,
        "filter[name]": reference.name,
        ...(reference.actor ? { "filter[actor]": reference.actor } : {}),
        "page[size]": String(PAGE),
        "page[number]": String(page),
    };
    return client.fetchQuery({ queryKey: ["works", "list", parameters], queryFn: () => get<Listing>("/works", parameters), staleTime: HOUR });
}

// The works of a reference's kind that carry its number; null when the kind is too large to read.
async function candidates(client: QueryClient, reference: Reference): Promise<Work[] | null> {
    const first = await list(client, reference, 1);
    if (!first) return [];
    const pages = Math.ceil(first.meta.total / PAGE);
    if (pages > LIMIT) return null;
    const rest = await Promise.all(Array.from({ length: Math.max(pages - 1, 0) }, (_, index) => list(client, reference, index + 2)));
    return [first, ...rest].flatMap((page) => page?.data ?? []).filter((work) => normal(work.attributes.number) === normal(reference.number));
}

interface WorkDocument {
    data: { id: string };
    included?: { type: string; attributes: { kind: string; key: string } }[];
}

function work(client: QueryClient, iri: string) {
    return client.fetchQuery({ queryKey: ["works", "one", iri], queryFn: () => get<WorkDocument>(`/works${iri}`), staleTime: HOUR });
}

// The registry's `entry` expressions are the gazette's texts (key language/issue/position): the
// one in the document's language when there is one.
function text(document: WorkDocument | null, language: string) {
    const entries = (document?.included ?? [])
        .filter((resource) => resource.type === "expressions" && resource.attributes.kind === "entry")
        .map((resource) => resource.attributes.key.split("/"))
        .filter((parts) => parts.length === 3 && parts.every(Boolean));
    const chosen = entries.find((parts) => parts[0] === language) ?? entries[0];
    return chosen ? { language: chosen[0]!, issue: chosen[1]!, position: chosen[2]! } : null;
}

export async function resolve(client: QueryClient, href: string, language: string): Promise<Resolution> {
    const reference = parseReference(href);
    if (!reference) return { status: "none" };
    let iri: string;
    if (reference.date) {
        // A dated address is a work's own IRI: the hub answers it, or says it does not know it.
        iri = `/akn/ma/${reference.type}/${reference.name}/${reference.actor ? `${reference.actor}/` : ""}${reference.date}/${reference.number}`;
    } else {
        const found = await candidates(client, reference);
        if (found === null) return { status: "unsearchable" };
        if (found.length === 0) return { status: "none" };
        if (found.length > 1) return { status: "ambiguous", count: found.length };
        iri = found[0]!.id;
    }
    const document = await work(client, iri);
    if (!document) return { status: "none" };
    return { status: "work", iri, text: text(document, language) };
}
