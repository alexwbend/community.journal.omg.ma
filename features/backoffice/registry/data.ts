// What the registry section and the backoffice home both read: /registry/counts, and the one
// vocabulary (statuses, pending reasons, document types) the labels and facets hang off.
import { useQuery } from "@tanstack/react-query";
import { API } from "../../../services/api";

export const STATUSES = ["identified", "identity-pending", "type-unknown"] as const;
export const PENDING = ["date", "number", "numbering", "work"] as const;
export const TYPES = [
    "amendmentList", "officialGazette", "documentCollection", "act", "bill", "debateReport",
    "debate", "statement", "amendment", "judgment", "portion", "doc",
] as const;
// Rows whose type is not known yet (status type-unknown) have a null type.
export const UNKNOWN = "unknown";

export const STATUS_COLORS: Record<string, string> = {
    identified: "green",
    "identity-pending": "orange",
    "type-unknown": "red",
};

export interface Count {
    documentType: string | null;
    name: string | null;
    source: string;
    kind: string;
    language: string | null;
    status: string;
    count: number;
}

// The FRBR spine beside the registry: the identities its rows point into, and the artifacts
// stored under them (/registry/counts meta).
export interface Spine {
    works: number;
    expressions: number;
    manifestations: number;
}

export interface Counts {
    rows: Count[];
    spine: Spine | null;
}

export interface Entry {
    id: string;
    attributes: {
        kind: string;
        key: string;
        source: string;
        type: string | null;
        name: string | null;
        labels: { ar: string; fr: string; en: string; type: string } | null;
        actor: string | null;
        actorLabels: { ar: string; fr: string; en: string } | null;
        status: string;
        pending: string[];
        work: string | null;
        expression: string | null;
        language: string | null;
        date: string | null;
        version: string | null;
        number: string | null;
        title: string | null;
        url: string | null;
        file: string | null;
        seenAt: string | null;
        createdAt: string | null;
        updatedAt: string | null;
    };
}

export async function get<T>(path: string, parameters?: URLSearchParams): Promise<T> {
    const url = new URL(path, API);
    if (parameters) url.search = parameters.toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load ${path}: ${response.status}`);
    return body;
}

export function useCounts() {
    return useQuery({
        queryKey: ["registry", "counts"],
        queryFn: async (): Promise<Counts> => {
            const body = await get<{ data: { attributes: Count }[]; meta?: { spine?: Spine } }>("/registry/counts");
            return { rows: body.data.map((row) => row.attributes), spine: body.meta?.spine ?? null };
        },
        staleTime: 60_000,
    });
}

// The IRI of a document: its expression, else its work.
export const iri = (entry: Entry) => entry.attributes.expression ?? entry.attributes.work;

export function registryPath(filters: Record<string, string | undefined>) {
    const parameters = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) if (value) parameters.set(name, value);
    const query = parameters.toString();
    return `/backoffice/registry${query ? `?${query}` : ""}`;
}
