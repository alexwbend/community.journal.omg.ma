// Every source model's rows, typed in the vocabulary (services/akn/vocabulary.ts): which Akoma
// Ntoso document type, which declared name, and — where the number is the body's own — which
// actor. One function per source model, each over the fields that model already stores, so the
// registry's normalize() of each source module reads its classification from here.
//
// A source row is a document of its own unless stated otherwise: an adala consolidated text, the
// French edition's issue and a marchespublics repost of a decree are *expressions* of a work the
// corpus already has (see each function), and the classification they return is that work's.
//
// Null means the row does not say what it is. The caller flags it; it is never guessed.
import { type Actor, type DocumentType, type Language, type Name, NAMES, nameFromTitle, nameOf } from "./vocabulary"

export interface Classification {
    type: DocumentType
    name: Name
    actor?: Actor
}

function of(name: Name, actor?: Actor): Classification {
    return { type: NAMES[name].type, name, ...(actor ? { actor } : {}) }
}

// ── sgg.gov.ma: the Bulletin officiel ─────────────────────────────────────────────────────────

// An issue, by its edition (sources/sgg.gov.ma/editions.ts). The general editions `ar` and `fr`
// are one series: an issue's French edition carries the Arabic one's number and date (ar/7500 and
// fr/7500 are both of 2026-04-16), so the two are the Arabic original and the French official
// translation — two expressions of one officialGazette work. The conventions editions number
// their own series from 1 (2018): a gazette of another name.
export function ofEdition(edition: string): (Classification & { language: Language }) | null {
    switch (edition) {
        case "ar":
            return { ...of("bulletin-officiel"), language: "ar" }
        case "fr":
            return { ...of("bulletin-officiel"), language: "fr" }
        case "ar-conventions":
            return { ...of("bulletin-officiel-conventions"), language: "ar" }
        case "fr-conventions":
            return { ...of("bulletin-officiel-conventions"), language: "fr" }
        default:
            return null
    }
}

// A text the gazette publishes, by its index line's type (services/index/types.ts) — falling back
// on its title's opening words when the line gave no type. The French edition's text is the
// French expression of the Arabic text's work, not a work of its own.
export function ofEntry(type: string, title?: string | null): Classification | null {
    const name = (type ? nameOf(type) : null) ?? (title ? nameFromTitle(title) : null)
    return name ? of(name) : null
}

// ── sgg.gov.ma: bill tracking (sources/sgg.gov.ma/legislation.ts) ────────────────────────────

export function ofBill(kind: string, title: string): Classification | null {
    switch (kind) {
        case "impact":
            return of("etude-impact")
        case "council":
            return of("ordre-du-jour")
        case "parliament":
        case "government": {
            // The drafts are titled as what they will be: "مشروع قانون رقم …", "مشروع مرسوم …".
            const name = nameFromTitle(title)
            return name && NAMES[name].type === "bill" ? of(name) : null
        }
        default:
            return null
    }
}

// ── the parliament sites (services/parliament/parse.ts) ───────────────────────────────────────

const WORK_NAMES: Record<string, Name> = {
    "bill": "projet-de-loi",
    "organic-bill": "projet-de-loi-organique",
    "framework-bill": "projet-de-loi-cadre",
    "decree-bill": "projet-de-decret-loi",
    "proposal": "proposition-de-loi",
    "organic-proposal": "proposition-de-loi-organique",
    "framework-proposal": "proposition-de-loi-cadre",
    "debates": "seance",
}

const CHAMBERS: Record<string, Actor> = {
    "chambredesrepresentants.ma": "chambre-des-representants",
    "chambredesconseillers.ma": "chambre-des-conseillers",
}

// A Version of a Work. The versions of a bill (tabled, referred, amended, adopted) are expressions
// of the bill's one work, each dated; a committee report is a debateReport of its own, numbered
// within the chamber that wrote it; an issue of a debates record is a debate, the chamber's own.
// Bills carry their own national number ("03.23"), shared by both chambers: no actor.
export function ofParliament(source: string, workKind: string, documentKind?: string | null): Classification | null {
    if (documentKind === "committee-report") return of("rapport-commission", CHAMBERS[source])
    const name = WORK_NAMES[workKind]
    if (!name) return null
    return name === "seance" ? of(name, CHAMBERS[source]) : of(name)
}

// ── courconstitutionnelle.ma ──────────────────────────────────────────────────────────────────

const COURTS: Record<number, Actor> = { 2: "chambre-constitutionnelle", 3: "conseil-constitutionnel", 4: "cour-constitutionnelle" }
const SPECIALTIES: Record<number, Name> = { 100: "controle-de-constitutionnalite", 200: "contentieux-electoral", 300: "competence-diverse" }

// A decision, by the site's institution and speciality selectors (sources/courconstitutionnelle.ma/
// site.ts). Each institution numbers its own decisions: the court is the actor.
export function ofDecision(instance: number, specialty: number): Classification | null {
    const actor = COURTS[instance]
    const name = SPECIALTIES[specialty]
    return actor && name ? of(name, actor) : null
}

// ── regulator portals (sources/shared/regulators.ts) ──────────────────────────────────────────

const REGULATORS: Record<string, Actor> = { "bam.ma": "bank-al-maghrib", "ammc.ma": "ammc" }

// A regulator's document: what its title opens with, else what its listing section holds. A
// regulator numbers its own circulars and decisions: the regulator is the actor — but a law or a
// decree it reposts is the national act's expression, numbered nationally: no actor.
export function ofRegulator(portal: string, section: string | null, title: string): Classification | null {
    const actor = REGULATORS[portal]
    const named = nameFromTitle(title)
    if (named) {
        if (NAMES[named].type !== "act") return of(named)
        return ["circulaire", "instruction", "decision"].includes(named) ? of(named, actor) : of(named)
    }
    const listed = (section ?? "").toLowerCase()
    if (/circulaires/.test(listed)) return of("circulaire", actor)
    if (/^decisions\//.test(listed)) return of("decision", actor)
    return null
}

// ── marchespublics.gov.ma ────────────────────────────────────────────────────────────────────

// A procurement document: the decree on public procurement and its arrêtés are reposts of the
// gazette's acts (their expressions); a cahier des charges is a doc of its own.
export function ofProcurement(section: string, title: string): Classification | null {
    const named = nameFromTitle(title)
    if (named) return of(named)
    if (nameOf(section) === "cahier-des-charges" || /cahiers? de charges?/i.test(section)) return of("cahier-des-charges")
    return null
}

// ── adala.justice.gov.ma ─────────────────────────────────────────────────────────────────────

// A consolidated in-force text: an expression of the act's work, at the version its upload dates.
// The portal's lawType names the kind (مرسوم, ظهير, Dahir, Décret…, "(نسخ)" marking a replaced
// text); its reading name is the fallback.
export function ofAdala(lawType: string | null, name: string | null): Classification | null {
    const named = (lawType ? nameOf(lawType) : null) ?? (name ? nameFromTitle(name) : null)
    return named && NAMES[named].type === "act" ? of(named) : null
}
