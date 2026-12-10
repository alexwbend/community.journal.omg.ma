// What a regulator document is, from the words the portal itself prints (title, listing section),
// and only when both are silent from the document's opening text. Pure functions, no database:
// core applies them when it reads a PDF's text (sources/shared/regulators.ts), the api reads the
// stored kind.
//
// The rule: the earliest instrument word in the source names the document (a title opens with
// its own name: "Décret n° ... portant application de la loi ..." is a decree, not a law;
// "Loi n° ... relative aux décisions ..." is a law), ties going to the order of the list below.
// One refinement: when that winner is the generic "decision", a marker of what the decision
// does (sanction > authorization > consultation) names it instead, because that is what a
// compliance reader acts on. So "Décision portant agrément" is an authorization and
// "Décision de sanction" is a sanction, while "Circulaire relative aux sanctions" stays a
// circular.
//
//   law             loi, قانون, texte législatif
//   decree          décret, dahir, ordonnance, ظهير, مرسوم
//   order           arrêté, قرار وزاري, مقرر
//   circular        circulaire, منشور: the regulator's interpretive instrument
//   instruction     instruction, directive, guideline, تعليمات
//   decision        décision, قرار: the default act
//   sanction        an enforcement act (amende, manquement, عقوبة)
//   authorization   an agrément, licence or habilitation
//   communique      communiqué, بلاغ
//   report          rapport, étude, enquête, تقرير: an analysis, not an act
//   consultation    a draft opened for comments (projet, consultation, استشارة)
//   press           communiqué de presse, discours, allocution
//   other           nothing said
//
// Folding is ./fold (NFD, combining marks dropped, tatweel
// dropped, lowercased, inner space collapsed), so Arabic harakat and French accents do not
// decide a kind. Markers are words or phrases, matched anywhere in the folded source.

import { fold } from "./fold";

export const KINDS = [
    "law",
    "decree",
    "order",
    "circular",
    "instruction",
    "decision",
    "sanction",
    "authorization",
    "communique",
    "report",
    "consultation",
    "press",
    "other",
] as const;

export type Kind = (typeof KINDS)[number];

export interface Signals {
    title: string;
    section?: string | null;
    text?: string | null;
}

interface Rule {
    kind: Kind;
    // Folded words or phrases; any one is enough.
    markers: readonly string[];
}

// The list's order is the tie-break (see the header).
const RULES: readonly Rule[] = [
    { kind: "law", markers: ["loi", "lois", "قانون", "تشريع"] },
    { kind: "decree", markers: ["decret", "decrets", "dahir", "ordonnance", "ظهير", "مرسوم"] },
    { kind: "order", markers: ["arrete", "arretes", "قرار وزاري", "مقرر"] },
    { kind: "circular", markers: ["circulaire", "circular", "منشور", "دورية"] },
    { kind: "instruction", markers: ["instruction", "instructions", "directive", "directives", "ligne directrice", "lignes directrices", "guideline", "guidelines", "تعليمات", "توجيه"] },
    { kind: "decision", markers: ["decision", "decisions", "rescrit", "قرار"] },
    { kind: "sanction", markers: ["sanction", "sanctions", "amende", "penalite", "manquement", "infraction", "عقوب", "غرام", "جزاء"] },
    { kind: "authorization", markers: ["agrement", "autorisation", "habilitation", "enregistrement", "licence", "ترخيص", "اعتماد", "اجاز"] },
    { kind: "communique", markers: ["communique", "communiques", "بلاغ", "بيان"] },
    { kind: "report", markers: ["rapport", "rapports", "etude", "etudes", "enquete", "تقرير", "دراس"] },
    { kind: "consultation", markers: ["consultation", "consultations", "projet de", "projets de", "appel a commentaires", "استشار", "مشروع"] },
    { kind: "press", markers: ["communique de presse", "press release", "discours", "allocution", "interview", "بلاغ صحفي", "بيان صحفي", "كلمة"] },
];

// What a generic decision is upgraded to, in this order, when one of these markers is present.
const ACTIVITY: readonly Kind[] = ["sanction", "authorization", "consultation"];

// The kind whose marker appears earliest in `folded`, ties going to the longer (more specific)
// marker, then to RULES' order: "communiqué de presse" beats "communiqué".
function earliest(folded: string, kinds: readonly Kind[] = RULES.map((rule) => rule.kind)): Kind | null {
    let best: { kind: Kind; at: number; length: number } | null = null;
    for (const rule of RULES) {
        if (!kinds.includes(rule.kind)) continue;
        const hits = rule.markers
            .map((marker) => ({ at: folded.indexOf(marker), length: marker.length }))
            .filter((hit) => hit.at >= 0);
        if (hits.length === 0) continue;
        const at = Math.min(...hits.map((hit) => hit.at));
        const length = Math.max(...hits.filter((hit) => hit.at === at).map((hit) => hit.length));
        if (best === null || at < best.at || (at === best.at && length > best.length)) best = { kind: rule.kind, at, length };
    }
    return best?.kind ?? null;
}

function read(source: string): Kind | null {
    const folded = fold(source);
    if (!folded) return null;
    const kind = earliest(folded);
    if (kind === null) return null;
    if (kind === "decision") return earliest(folded, ACTIVITY) ?? kind;
    return kind;
}

// The kind of one document. The title speaks first, then the listing section, then (only when
// both are silent) the opening of the text layer: a document's first lines carry its own
// heading, while its body may cite any other kind of instrument.
export function kindOf(document: Signals): Kind {
    return (
        read(document.title) ??
        read(document.section ?? "") ??
        read((document.text ?? "").slice(0, 1_200)) ??
        "other"
    );
}
