import type { Source } from "../../services/chat/scope";

// What the workbench passes between its parts: a place in the corpus to open in the reader pane -
// a text by its address, optionally at one element of its act and in one of the reader's views.
export type View = "act" | "text" | "citations" | "rules" | "pdf";

export interface Target {
    language: string;
    issue: string;
    position: number;
    eId?: string;
    title?: string | null;
    view?: View;
}

// One tab per text: opening a text that is already open goes to it.
export const targetKey = (target: Pick<Target, "language" | "issue" | "position">) => `${target.language}/${target.issue}/${target.position}`;

// The same place in the explorer: where a link goes when it is opened outside the pane.
export function explorerPath(target: Target): string {
    const path = `/explorer/${encodeURIComponent(target.language)}/${encodeURIComponent(target.issue)}/${target.position}`;
    return target.eId ? `${path}?view=akn#${encodeURIComponent(target.eId)}` : path;
}

export const asTarget = (source: Source): Target => ({
    language: source.language,
    issue: source.issue,
    position: source.position,
    ...(source.eId ? { eId: source.eId } : {}),
    title: source.title ?? null,
});

// A source as a chip names it: its title, and the element when it is one.
export function sourceName(source: Source, untitled: string): string {
    const name = source.title ?? untitled;
    const element = source.label ?? source.eId;
    return element ? `${element} · ${name}` : name;
}

// The kinds of text, as the corpus stores them (French words): what the type hint chooses from.
export const TYPES = [
    "dahir",
    "dahir-loi",
    "loi",
    "loi organique",
    "loi-cadre",
    "décret",
    "décret-loi",
    "arrêté",
    "arrêté conjoint",
    "décision",
    "décision conjointe",
    "circulaire",
    "avis",
    "convention",
    "accord",
    "protocole",
] as const;
