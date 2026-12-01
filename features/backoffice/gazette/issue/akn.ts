import { API } from "../../../../services/api";
import { useQuery } from "@tanstack/react-query";


export interface Report {
    pages: number;
    index: { pages: number[]; entries: number };
    texts: { total: number; located: { number: number; page: number; order: number }; paragraphs: number };
    warnings: string[];
    durations: Record<string, number>;
}

export interface Akn {
    report: Report;
    xml: string; // Akoma Ntoso
    html: string; // its rendering for <la-akoma-ntoso> (services/akomantoso/html.xsl)
}

export function aknUrl(language: string, number: string, format: "" | ".xml" | ".html" = ""): string {
    return new URL(`/issues/${encodeURIComponent(language)}/${encodeURIComponent(number)}/akn${format}`, API).toString();
}

// The issue in Akoma Ntoso, transformed by the API from its archived PDF. Shared by the read and akoma ntoso
// tabs, so the issue is transformed once.
export function useAkn(language: string, number: string) {
    return useQuery({
        queryKey: ["issue", language, number, "akn"],
        queryFn: async (): Promise<Akn> => {
            const response = await fetch(aknUrl(language, number));
            const body = await response.json();
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Transform failed: ${response.status}`);
            return body;
        },
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
    });
}
