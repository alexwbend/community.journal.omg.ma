import { API } from "../../services/api";

// What the explorer reads from the api (JSON:API resources, see openapi.yaml), reduced to what it shows.
export interface Issue {
    id: string;
    attributes: { language: string; number: string; date: string; entries: number };
    links: { source: string; archive: string };
    meta?: { archived: boolean };
}

export interface Entry {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        type: string;
        textNumber: string | null;
        date: string | null;
        title: string | null;
        printedStart: number;
        printedEnd: number | null;
    };
    // The text the entry announces, when it is available.
    relationships: { text: { data: { id: string } | null } };
}

export interface Text {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        type: string;
        textNumber: string | null;
        date: string | null;
        title: string | null;
        pdfStart: number | null;
        lines: string[];
    };
    links: { body: string };
    relationships?: {
        // The text's converted act, when one is stored: the gate's verdict and who converted it
        // (the XML and rendering are the act's own at /akns/…/xml and …/akn.html).
        akn?: {
            data: { type: "akns"; id: string };
            meta: { valid: boolean; fidelity: number; precision: number; source: string };
        };
    };
}

export interface Collection<T> {
    data: T[];
    meta: { total: number };
}

// GET on the api: the JSON:API document, or an error carrying the api's own message.
export async function get<T>(path: string, parameters: Record<string, string> = {}): Promise<T> {
    const url = new URL(path, API);
    url.search = new URLSearchParams(parameters).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body.errors?.[0]?.detail ?? `Request failed: ${response.status}`), { status: response.status });
    return body;
}

export function issuePath(language: string, number: string) {
    return `/explorer/${language}/${encodeURIComponent(number)}`;
}

export function textPath(language: string, number: string, position: number) {
    return `${issuePath(language, number)}/${position}`;
}

// The PDF of an issue: the archived copy, or sgg.gov.ma's until it is archived.
export function pdf(issue: Issue) {
    return issue.meta?.archived ? issue.links.archive : issue.links.source;
}
