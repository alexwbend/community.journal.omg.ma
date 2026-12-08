// The vocabulary against the standard it follows and the sources it absorbs: every name declared
// under one of the schema's twelve document types, every spelling the sources use resolving, the
// IRIs the converted acts already carry minted and read back unchanged.
//
//   bun test services/akn/vocabulary
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { TYPES as ENTRY_TYPES } from "../index/types"
import { DOCUMENT_KINDS, WORK_KINDS } from "../parliament/parse"
import { KIND_NAMES } from "../../sources/sgg.gov.ma/legislation"
import { EDITION_KEYS } from "../../sources/sgg.gov.ma/editions"
import { INSTANCES, SPECIALTIES } from "../../sources/courconstitutionnelle.ma/site"
import { ofAdala, ofBill, ofDecision, ofEdition, ofEntry, ofParliament, ofProcurement, ofRegulator } from "./classify"
import {
    ACTORS, NAMES, TYPES, componentIri, expressionIri, fold, isType, manifestationIri, nameFromTitle, nameOf, namesOf, numberOf, parseWorkIri, workIri,
    type Name,
} from "./vocabulary"
import { EXAMPLES } from "./refs"

test("the types are the schema's document elements, all twelve", () => {
    // Read from the OASIS schema itself when tooling.omg.ma sits beside the repository (as the gate
    // resolves it); the twelve as Core vocabulary 4.2.1 lists them otherwise.
    const xsd = path.resolve(import.meta.dirname, "../../../../tooling.omg.ma/laboratory/nkyimu/akomantoso30.xsd")
    let fromSchema: string[] | null = null
    try {
        const schema = readFileSync(xsd, "utf8")
        const choice = schema.match(/<xsd:group name="documentType">[\s\S]*?<\/xsd:group>/)?.[0] ?? ""
        fromSchema = [...choice.matchAll(/<xsd:element ref="(\w+)"/g)].map((match) => match[1]!)
    } catch {}
    expect(TYPES.length).toBe(12)
    if (fromSchema?.length) expect([...TYPES].sort() as string[]).toEqual([...fromSchema].sort())
})

test("every name is declared under a schema type, with its three labels", () => {
    for (const [name, declared] of Object.entries(NAMES)) {
        expect(isType(declared.type)).toBe(true)
        expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/)
        expect(declared.ar && declared.fr && declared.en).toBeTruthy()
    }
    // Nothing of a type fits nothing: every type the corpus holds has names; doc is the catch-all.
    expect(namesOf("doc")).toContain("texte")
})

test("spellings: French, Arabic, accents, hyphens, adala's (نسخ)", () => {
    expect(nameOf("Décret")).toBe("decret")
    expect(nameOf("decree")).toBe("decret")
    expect(nameOf("arrêté conjoint")).toBe("arrete-conjoint")
    expect(nameOf("arrete_conjointe")).toBe("arrete-conjoint")
    expect(nameOf("ظهير")).toBe("dahir")
    expect(nameOf("ظهير (نسخ)")).toBe("dahir")
    expect(nameOf("قانون إطار")).toBe("loi-cadre")
    expect(nameOf("Dahir")).toBe("dahir")
    expect(nameOf("nothing of the sort")).toBeNull()
    expect(fold("  Loi-Cadre ")).toBe("loi cadre")
})

test("titles: the longest opening wins, whole words only", () => {
    expect(nameFromTitle("قانون تنظيمي رقم 026.26 يتعلق")).toBe("loi-organique")
    expect(nameFromTitle("قانون رقم 81.14")).toBe("loi")
    expect(nameFromTitle("قرار مشترك لوزير")).toBe("arrete-conjoint")
    expect(nameFromTitle("مشروع مرسوم بقانون يقضي")).toBe("projet-de-decret-loi")
    expect(nameFromTitle("Circulaire n° 5/G/2022 relative")).toBe("circulaire")
    expect(nameFromTitle("Ordre du jour du Conseil")).toBe("ordre-du-jour")
    expect(nameFromTitle("قانونية الإجراءات")).toBeNull()
})

test("every spelling the index vocabulary holds resolves", () => {
    for (const type of ENTRY_TYPES) expect(ofEntry(type)).not.toBeNull()
    expect(ofEntry("dahir")).toEqual({ type: "act", name: "dahir" })
    expect(ofEntry("communiqué")).toEqual({ type: "statement", name: "communique" })
    expect(ofEntry("minutes")).toEqual({ type: "doc", name: "proces-verbal" })
    expect(ofEntry("other")).toEqual({ type: "doc", name: "texte" })
    expect(ofEntry("", "مرسوم رقم 2.22.208")).toEqual({ type: "act", name: "decret" })
    expect(ofEntry("", "")).toBeNull()
})

test("the services/akomantoso title prefixes resolve to the same names", () => {
    const prefixes: [string, Name][] = [
        ["ظهير شريف رقم", "dahir"], ["قانون تنظيمي", "loi-organique"], ["قانون رقم", "loi"], ["مرسوم", "decret"],
        ["قرار مشترك", "arrete-conjoint"], ["قرار", "arrete"], ["مقرر", "decision"], ["منشور", "circulaire"],
        ["إعلان", "avis"], ["بلاغ", "communique"],
    ]
    for (const [title, name] of prefixes) expect(nameFromTitle(title)).toBe(name)
})

test("every edition, bill kind, parliamentary kind and court selector classifies", () => {
    for (const edition of EDITION_KEYS) expect(ofEdition(edition)?.type).toBe("officialGazette")
    expect(ofEdition("ar")?.name).toBe(ofEdition("fr")?.name!) // one series, two expressions
    expect(ofEdition("ar-conventions")?.name).toBe("bulletin-officiel-conventions")

    expect(ofBill("impact", "")).toEqual({ type: "doc", name: "etude-impact" })
    expect(ofBill("council", "")).toEqual({ type: "doc", name: "ordre-du-jour" })
    expect(ofBill("government", "مشروع مرسوم يتعلق")).toEqual({ type: "bill", name: "projet-de-decret" })
    expect(ofBill("parliament", "مشروع قانون رقم 03.23")).toEqual({ type: "bill", name: "projet-de-loi" })
    expect(ofBill("parliament", "قانون رقم 03.23")).toBeNull() // not a bill's title: flagged, not guessed
    for (const kind of KIND_NAMES) expect(["impact", "council", "parliament", "government"]).toContain(kind)

    for (const kind of WORK_KINDS) expect(ofParliament("parlement.ma", kind)).not.toBeNull()
    for (const kind of DOCUMENT_KINDS) expect(ofParliament("chambredesrepresentants.ma", "bill", kind)).not.toBeNull()
    expect(ofParliament("chambredesrepresentants.ma", "bill", "amended")).toEqual({ type: "bill", name: "projet-de-loi" })
    expect(ofParliament("chambredesconseillers.ma", "bill", "committee-report")).toEqual({
        type: "debateReport", name: "rapport-commission", actor: "chambre-des-conseillers",
    })
    expect(ofParliament("parlement.ma", "debates", "debates")?.type).toBe("debate")

    for (const instance of Object.values(INSTANCES))
        for (const specialty of Object.values(SPECIALTIES)) expect(ofDecision(instance, specialty)?.type).toBe("judgment")
    expect(ofDecision(4, 100)).toEqual({ type: "judgment", name: "controle-de-constitutionnalite", actor: "cour-constitutionnelle" })
    expect(ofDecision(9, 100)).toBeNull()
})

test("regulators, procurement, adala", () => {
    expect(ofRegulator("ammc.ma", "reglementations/circulaires:en-vigueur", "Circulaire n° 01/24")).toEqual({
        type: "act", name: "circulaire", actor: "ammc",
    })
    expect(ofRegulator("ammc.ma", "decisions/sanctions", "Sanction prononcée à l'encontre de X")).toEqual({
        type: "act", name: "decision", actor: "ammc",
    })
    expect(ofRegulator("bam.ma", "statut-et-missions", "Loi n° 40-17 portant statut de Bank Al-Maghrib")).toEqual({ type: "act", name: "loi" })
    expect(ofRegulator("bam.ma", "statut-et-missions", "Rapport annuel")).toEqual({ type: "doc", name: "rapport" })

    expect(ofProcurement("Cahiers de charge", "CCAG travaux")).toEqual({ type: "doc", name: "cahier-des-charges" })
    expect(ofProcurement("Décret relatif aux marchés publics", "Décret n° 2-22-431")).toEqual({ type: "act", name: "decret" })

    expect(ofAdala("مرسوم", null)).toEqual({ type: "act", name: "decret" })
    expect(ofAdala("Dahir", null)).toEqual({ type: "act", name: "dahir" })
    expect(ofAdala("ظهير (نسخ)", null)).toEqual({ type: "act", name: "dahir" })
    expect(ofAdala(null, "قانون رقم 9.88")).toEqual({ type: "act", name: "loi" })
    expect(ofAdala("بلاغ", null)).toBeNull() // not an act: adala's corpus is in-force acts
})

test("numbers keep their separators as dashes; none is nn", () => {
    expect(numberOf("2.21.928")).toBe("2-21-928")
    expect(numberOf("297/26")).toBe("297-26")
    expect(numberOf("7554-bis")).toBe("7554-bis")
    expect(numberOf(" 9.88 ")).toBe("9-88")
    expect(numberOf("")).toBe("nn")
    expect(numberOf(null)).toBe("nn")
})

test("the converted acts' IRIs mint and read back unchanged", () => {
    const iris = new Set<string>()
    for (const file of ["6291-1", "7082-2"]) {
        const xml = readFileSync(path.join(EXAMPLES, `${file}.xml`), "utf8")
        for (const match of xml.matchAll(/<FRBRWork>[\s\S]*?<FRBRuri value="([^"]*)"/g)) iris.add(match[1]!)
    }
    expect(iris.size).toBe(3) // the dahir and its law, the decree
    for (const iri of iris) {
        const work = parseWorkIri(iri)
        expect(work).not.toBeNull()
        expect(workIri(work!)).toBe(iri)
    }
    const dahir = "/akn/ma/act/dahir/2014-08-22/1-14-146"
    expect(expressionIri(dahir, "ar", "2014-09-15")).toBe(`${dahir}/ara@2014-09-15`)
    expect(manifestationIri(expressionIri(dahir, "ar", "2014-09-15"))).toBe(`${dahir}/ara@2014-09-15.akn`)
    expect(componentIri(expressionIri(dahir, "ar", "2014-09-15"))).toBe(`${dahir}/ara@2014-09-15/!main`)
    expect(expressionIri(dahir, "fr")).toBe(`${dahir}/fra@`)
})

test("actors sit in their slot, and read back as actors, not numbers", () => {
    const judgment = workIri({ country: "ma", ...ofDecision(4, 100)!, date: "2026-07-14", number: numberOf("297/26") })
    expect(judgment).toBe("/akn/ma/judgment/controle-de-constitutionnalite/cour-constitutionnelle/2026-07-14/297-26")
    expect(parseWorkIri(judgment)).toEqual({
        country: "ma", type: "judgment", name: "controle-de-constitutionnalite", actor: "cour-constitutionnelle", date: "2026-07-14", number: "297-26",
    })
    const gazette = workIri({ country: "ma", ...ofEdition("fr")!, date: "2026-04-16", number: "7500" })
    expect(gazette).toBe("/akn/ma/officialGazette/bulletin-officiel/2026-04-16/7500")
    const local = workIri({ country: "ma-cas", type: "act", name: "arrete", date: "2025", number: null })
    expect(local).toBe("/akn/ma-cas/act/arrete/2025/nn")
    expect(parseWorkIri(local)?.number).toBeNull()
    for (const actor of Object.keys(ACTORS)) expect(actor in NAMES).toBe(false) // a slug is a name or an actor, never both
})

test("an IRI is never minted from what the vocabulary does not declare", () => {
    expect(() => workIri({ country: "ma", type: "judgment", name: "dahir", date: "2020", number: "1" })).toThrow(/declared under act/)
    expect(() => workIri({ country: "ma", type: "act", name: "statute" as Name, date: "2020", number: "1" })).toThrow(/not a declared name/)
    expect(() => workIri({ country: "MAR", type: "act", name: "loi", date: "2020", number: "1" })).toThrow(/ISO 3166/)
    expect(() => workIri({ country: "ma", type: "act", name: "loi", date: "20-1-2020", number: "1" })).toThrow(/YYYY/)
    expect(parseWorkIri("/akn/ma/act/statute/2020/1")).toBeNull()
    expect(parseWorkIri("/ontology/organization/ma/sgg")).toBeNull()
})
