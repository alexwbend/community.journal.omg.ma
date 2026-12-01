import { API } from "../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Tag, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

// One of core's rules (core/services/flags/rules.ts), as /flags/rules serves it: the vocabulary
// behind every flag's code, severity and meaning. It is data, served by the api — not restated here.
export interface Rule {
    code: string;
    subject: "entry" | "text";
    stage: "index" | "texts" | "location";
    severity: "serious" | "warning" | "note";
    meaning: string;
}

// An open flag as the api includes it on an entry (attributes.flags) or a text (attributes.checks):
// which rule it fails, how badly, and what was observed.
export interface OpenFlag {
    code: string;
    severity: string;
    detail: unknown;
}

// Core's rules table, fetched once: one copy shared by the queue, the entries and the texts.
export function useRules() {
    const query = useQuery({
        queryKey: ["flags", "rules"],
        staleTime: Infinity,
        queryFn: async (): Promise<Rule[]> => {
            const response = await fetch(new URL("/flags/rules", API), { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load the rules: ${response.status}`);
            return body.data.map((resource: { id: string; attributes: Rule }) => ({ ...resource.attributes, code: resource.id }));
        },
    });
    const byCode = useMemo(() => new Map((query.data ?? []).map((rule) => [rule.code, rule])), [query.data]);
    return { rules: query.data, byCode, isFetching: query.isFetching, isError: query.isError, error: query.error };
}

// A tag's colour for a severity: red for what would break a reader, orange for what misleads,
// grey for a note on the processing alone. Order reads as displayed worst first.
export const SEVERITY_COLORS: Record<string, string> = { serious: "error", warning: "warning", note: "default" };
export const SEVERITY_ORDER: Record<string, number> = { serious: 0, warning: 1, note: 2 };

// What a detail says in one short line: a note as written, a page as `p. 49`, an offset's kind as
// the word it is; anything else as its JSON.
export function detailText(detail: unknown): string | undefined {
    if (detail === null || detail === undefined) return undefined;
    if (typeof detail === "string") return detail;
    if (typeof detail === "number" || typeof detail === "boolean") return String(detail);
    if (typeof detail === "object") {
        const record = detail as Record<string, unknown>;
        if (typeof record.note === "string") return record.note;
        if (typeof record.page === "number") return `p. ${record.page}`;
        if (typeof record.offset === "string") return record.offset;
    }
    return JSON.stringify(detail);
}

// One open flag as a tag, coloured by its severity, the rule's name (the note itself for the
// free-note rule) in the current language; the tooltip holds the rule's meaning and the detail.
export default function FlagTag(properties: { flag: OpenFlag }) {
    const { t } = useTranslation();
    const { byCode } = useRules();
    const { code, severity } = properties.flag;
    const detail = detailText(properties.flag.detail);
    const meaning = byCode.get(code)?.meaning;
    const label = code === "other" && detail ? detail : t(`backoffice.flags.codes.${code}`, { defaultValue: code });
    return (
        <Tooltip title={[meaning, detail].filter(Boolean).join(" — ") || undefined}>
            <Tag color={SEVERITY_COLORS[severity] ?? "warning"} className="me-0 whitespace-normal">
                {label}
            </Tag>
        </Tooltip>
    );
}
