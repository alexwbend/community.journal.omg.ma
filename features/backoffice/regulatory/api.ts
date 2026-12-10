// The regulatory watch's window onto the api (RFC-0002): the organization's documents, its
// watchlists, their triage and notes, its digest. The api's shapes are in openapi.yaml; the types
// below are the parts this window reads. Every call carries the signed-in account's access token:
// the organization's routes prove the membership server-side, the window only presents it.

import { KINDS } from "../../../core/services/regulators/classify";
import { API } from "../../../services/api";

export { KINDS };
export type { Kind } from "../../../core/services/regulators/classify";

const MEDIA = "application/vnd.api+json";

export const STATES = ["new", "reading", "action", "dismissed", "archived"] as const;
export type State = (typeof STATES)[number];

export interface Organization {
    type: "organizations";
    id: string;
    attributes: { slug: string; name: string; role: "owner" | "member" };
}

export interface Watchlist {
    type: "watchlists";
    id: string;
    attributes: { name: string; portal: string | null; sections: string[]; keywords: string[] };
}

export interface Note {
    id: string;
    subject: string;
    body: string;
    createdAt: string;
}

export interface InboxDocument {
    type: "regulator-documents";
    id: string;
    attributes: {
        portal: string;
        documentId: string;
        title: string;
        section: string | null;
        date: string | null;
        url: string;
        kind: string | null;
        hasText: boolean;
        changed: boolean;
        changedAt: string | null;
        state: State;
        assignee: string | null;
        watchlists: string[];
        notes: number;
        updatedAt: string | null;
        text?: string | null;
        notesList?: Note[];
    };
}

export interface Digest {
    since: string;
    days: number;
    portals: { portal: string; total: number; changed: number; latest: string | null }[];
    watchlists: number;
    documents: { portal: string; documentId: string; title: string; section: string | null; kind: string | null; date: string | null; url: string; changedAt: string | null }[];
    total: number;
}

interface Page<T> {
    data: T[];
    meta?: { total?: number };
}

async function trouble(response: Response): Promise<Error> {
    const body = await response.json().catch(() => ({}));
    return new Error(body?.errors?.[0]?.detail ?? `The api refused: ${response.status}`);
}

function address(path: string, params?: Record<string, string | number | undefined>): URL {
    const url = new URL(path, API);
    for (const [name, value] of Object.entries(params ?? {})) {
        if (value !== undefined && value !== "") url.searchParams.set(name, String(value));
    }
    return url;
}

async function call<T>(path: string, token: string, init: { method?: string; body?: string } = {}, params?: Record<string, string | number | undefined>): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: MEDIA };
    if (init.body) headers["Content-Type"] = MEDIA;
    const response = await fetch(address(path, params), { method: init.method, body: init.body, headers });
    if (!response.ok) throw await trouble(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
}

const body = (type: string, attributes: Record<string, unknown>) => JSON.stringify({ data: { type, attributes } });

export const organizations = (token: string) => call<{ data: Organization[] }>("/organizations", token);

export const createOrganization = (token: string, slug: string, name: string) =>
    call<{ data: Organization }>("/organizations", token, { method: "POST", body: body("organizations", { slug, name }) });

export const watchlists = (token: string, slug: string) => call<{ data: Watchlist[] }>(`/organizations/${slug}/watchlists`, token);

export const createWatchlist = (token: string, slug: string, attributes: { name: string; portal: string | null; sections: string[]; keywords: string[] }) =>
    call<{ data: Watchlist }>(`/organizations/${slug}/watchlists`, token, { method: "POST", body: body("watchlists", attributes) });

export const deleteWatchlist = (token: string, slug: string, id: string) =>
    call<void>(`/organizations/${slug}/watchlists/${id}`, token, { method: "DELETE" });

export const inbox = (token: string, slug: string, params: Record<string, string | number | undefined>) =>
    call<Page<InboxDocument> & { meta?: { total?: number; watchlists?: number } }>(`/organizations/${slug}/documents`, token, {}, params);

export const readDocument = (token: string, slug: string, portal: string, id: string) =>
    call<{ data: InboxDocument }>(`/organizations/${slug}/documents/${encodeURIComponent(portal)}/${encodeURIComponent(id)}`, token);

export const triage = (token: string, slug: string, portal: string, id: string, attributes: { state?: State; assignee?: string | null }) =>
    call<{ data: { id: string; attributes: { state: State; assignee: string | null; updatedAt: string } } }>(
        `/organizations/${slug}/documents/${encodeURIComponent(portal)}/${encodeURIComponent(id)}`,
        token,
        { method: "PATCH", body: body("triage", attributes) },
    );

export const note = (token: string, slug: string, portal: string, id: string, text: string) =>
    call<{ data: { id: string; attributes: Note } }>(
        `/organizations/${slug}/documents/${encodeURIComponent(portal)}/${encodeURIComponent(id)}/notes`,
        token,
        { method: "POST", body: body("notes", { body: text }) },
    );

export const digest = (token: string, slug: string, days: number) => call<Digest>(`/organizations/${slug}/digest`, token, {}, { days });

// The CSV export is a file, not a document: fetched with the token, then handed to the browser.
export async function exportCsv(token: string, slug: string, days: number): Promise<void> {
    const response = await fetch(address(`/organizations/${slug}/export.csv`, { days }), {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" },
    });
    if (!response.ok) throw await trouble(response);
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `regulatory-watch-${slug}-${days}d.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
}
