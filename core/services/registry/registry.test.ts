// The registry's rows from fixtures of every source model: what each identifies, what waits and
// why, and the hash that keeps the collector's re-runs from writing anything.
//
//   bun test services/registry
import { expect, test } from "bun:test"
import { parseWorkIri } from "../akn/vocabulary"
import {
    hashOf, identify, numberFromTitle, ofAdalaRow, ofBillRow, ofDecisionRow, ofEntryRow, ofIssueRow, ofProcurementRow, ofRegulatorRow, ofVersionRow,
    type Registered,
} from "."

const seenAt = new Date("2026-12-08T20:00:00Z")
const d = (day: string) => new Date(`${day}T00:00:00Z`)

test("an issue is always identified; the French edition is the same work in French", () => {
    const ar = ofIssueRow({ language: "ar", number: "7500", date: d("2026-04-16"), url: "/BO/AR/7500.pdf", seenAt })
    const fr = ofIssueRow({ language: "fr", number: "7500", date: d("2026-04-16"), url: "https://www.sgg.gov.ma/BO/FR/7500.pdf", seenAt })
    expect(ar.status).toBe("identified")
    expect(ar.work).toBe("/akn/ma/officialGazette/bulletin-officiel/2026-04-16/7500")
    expect(fr.work).toBe(ar.work)
    expect(ar.expression).toBe(`${ar.work}/ara@2026-04-16`)
    expect(fr.expression).toBe(`${ar.work}/fra@2026-04-16`)
    expect(ar.url).toBe("https://www.sgg.gov.ma/BO/AR/7500.pdf")
    expect(ar.file).toBe("ar/7500.pdf")
    const conventions = ofIssueRow({ language: "ar-conventions", number: "12", date: d("2024-01-04"), url: "/x.pdf", seenAt })
    expect(conventions.work).toBe("/akn/ma/officialGazette/bulletin-officiel-conventions/2024-01-04/12")
    expect(conventions.file).toBe("ar-conventions/12.pdf")
})

const issue = { date: d("2014-09-15"), url: "/BO/AR/6291.pdf", seenAt }

test("an entry mints the converted act's own IRI; both editions meet on one work", () => {
    const ar = ofEntryRow({ language: "ar", number: "6291", position: 1, type: "dahir", textNumber: "1.14.146", date: d("2014-08-22"), title: "ظهير شريف رقم 1.14.146", Issue: issue })
    expect(ar.status).toBe("identified")
    // The IRI digits.solutions' conversion of this very text carries (services/akn/examples/6291-1.xml).
    expect(ar.work).toBe("/akn/ma/act/dahir/2014-08-22/1-14-146")
    expect(ar.expression).toBe("/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15")
    const fr = ofEntryRow({ language: "fr", number: "6291", position: 1, type: "dahir", textNumber: "1-14-146", date: d("2014-08-22"), title: "Dahir n° 1-14-146", Issue: issue })
    expect(fr.work).toBe(ar.work)
    expect(fr.expression).toBe("/akn/ma/act/dahir/2014-08-22/1-14-146/fra@2014-09-15")
})

test("an entry missing its date or number waits, typed; one that says nothing is type-unknown", () => {
    const undated = ofEntryRow({ language: "ar", number: "6291", position: 2, type: "décret", textNumber: "2.14.500", date: null, title: null, Issue: issue })
    expect(undated).toMatchObject({ status: "identity-pending", pending: "date", type: "act", name: "decret", work: null, expression: null })
    const notice = ofEntryRow({ language: "ar", number: "6291", position: 3, type: "avis", textNumber: null, date: d("2014-09-10"), title: "إعلان", Issue: issue })
    expect(notice).toMatchObject({ status: "identity-pending", pending: "number", type: "doc", name: "avis" })
    const both = ofEntryRow({ language: "ar", number: "6291", position: 4, type: "loi", textNumber: null, date: null, title: null, Issue: issue })
    expect(both.pending).toBe("date,number")
    const unknown = ofEntryRow({ language: "ar", number: "6291", position: 5, type: "", textNumber: null, date: null, title: "", Issue: issue })
    expect(unknown).toMatchObject({ status: "type-unknown", type: null, name: null, pending: null, work: null })
})

test("bill tracking: drafts by their title's number and council date; agendas by the meeting day", () => {
    const draft = ofBillRow({
        kind: "government", path: "/Portals/0/x.pdf", url: "https://www.sgg.gov.ma/Portals/0/x.pdf", title: "مشروع قانون رقم 03.23 يتعلق بالمسطرة الجنائية",
        governmentCouncilAt: d("2023-03-02"), ministerialCouncilAt: null, seenAt,
    })
    expect(draft.work).toBe("/akn/ma/bill/projet-de-loi/2023-03-02/03-23")
    expect(draft.file).toBe("bills/government/Portals/0/x.pdf")
    const deposited = ofBillRow({ kind: "parliament", path: "/p.pdf", url: "u", title: "مشروع قانون رقم 03.23", governmentCouncilAt: null, ministerialCouncilAt: null, seenAt })
    expect(deposited.pending).toBe("date")
    const agenda = ofBillRow({ kind: "council", path: "/c.pdf", url: "u", title: "جدول أعمال مجلس الحكومة", governmentCouncilAt: d("2026-11-27"), ministerialCouncilAt: null, seenAt })
    expect(agenda).toMatchObject({ status: "identified", work: "/akn/ma/doc/ordre-du-jour/2026-11-27/nn" })
    const impact = ofBillRow({ kind: "impact", path: "/i.pdf", url: "u", title: "دراسة الأثر", governmentCouncilAt: null, ministerialCouncilAt: null, seenAt })
    expect(impact).toMatchObject({ type: "doc", name: "etude-impact", status: "identity-pending" })
})

test("parliament: a bill's versions are expressions of one work; reports and debates wait for their numbering", () => {
    const work = { kind: "bill", title: "مشروع قانون رقم 60.26", firstDate: d("2026-05-04") }
    const tabled = ofVersionRow({ source: "chambredesrepresentants.ma", number: "60.26", position: 1, kind: "tabled", label: "كما أودع", date: d("2026-05-04"), url: "u1", seenAt }, work, "parliament/x/60.26/1.pdf")
    const adopted = ofVersionRow({ source: "chambredesrepresentants.ma", number: "60.26", position: 3, kind: "adopted", label: "كما وافق عليه", date: d("2026-07-01"), url: "u3", seenAt }, work, null)
    expect(tabled.work).toBe("/akn/ma/bill/projet-de-loi/2026-05-04/60-26")
    expect(adopted.work).toBe(tabled.work)
    expect(tabled.expression).toBe(`${tabled.work}/ara@2026-05-04`)
    expect(adopted.expression).toBe(`${tabled.work}/ara@2026-07-01`)
    const report = ofVersionRow({ source: "chambredesconseillers.ma", number: "60.26", position: 2, kind: "committee-report", label: "تقرير", date: d("2026-06-01"), url: "u2", seenAt }, work, null)
    expect(report).toMatchObject({ type: "debateReport", actor: "chambre-des-conseillers", status: "identity-pending", pending: "numbering" })
})

test("decisions are identified by the court's own number, the court as actor", () => {
    const row = ofDecisionRow({ sourceId: 2161, instance: 4, specialty: 100, number: "297/26", date: d("2026-07-14"), seenAt })
    expect(row.work).toBe("/akn/ma/judgment/controle-de-constitutionnalite/cour-constitutionnelle/2026-07-14/297-26")
    expect(row.file).toBe("courconstitutionnelle.ma/2161.html")
    expect(parseWorkIri(row.work!)?.actor).toBe("cour-constitutionnelle")
})

test("regulators, procurement, adala", () => {
    const circular = ofRegulatorRow(
        { portal: "ammc.ma", id: "/sites/default/files/circ-01-24.pdf", title: "Circulaire n° 01/24 relative à …", section: "reglementations/circulaires:en-vigueur", date: d("2024-02-01"), url: "u", seenAt },
        "regulators/ammc.ma/circ-01-24-abc.pdf",
    )
    expect(circular.work).toBe("/akn/ma/act/circulaire/ammc/2024-02-01/01-24")
    expect(circular.expression).toBe(`${circular.work}/fra@2024-02-01`)
    expect(circular.key).toBe("ammc.ma/sites/default/files/circ-01-24.pdf")

    // A national act a portal reposts waits for the gazette's work: the listing date is no act's date.
    const decree = ofRegulatorRow({ portal: "bam.ma", id: "/d.pdf", title: "Décret n° 2-14-500 du 20 août 2014", section: "textes", date: d("2024-06-01"), url: "u", seenAt }, null)
    expect(decree).toMatchObject({ type: "act", name: "decret", actor: null, status: "identity-pending", pending: "date,work", work: null, number: "2-14-500" })
    expect(decree.version).toEqual(d("2024-06-01"))
    const reposted = ofProcurementRow({ name: "2-12-349", language: "fr", section: "Réglementation", title: "Décret n° 2-12-349 relatif aux marchés publics", url: "u", seenAt })
    expect(reposted).toMatchObject({ name: "decret", status: "identity-pending", pending: "date,work" })

    const cahier = ofProcurementRow({ name: "ccag-travaux-fr", language: "fr", section: "Cahiers de charge", title: "CCAG travaux", url: "u", seenAt })
    expect(cahier).toMatchObject({ type: "doc", name: "cahier-des-charges", status: "identity-pending", pending: "date,number", file: "marchespublics/ccag-travaux-fr.pdf" })

    const consolidated = ofAdalaRow({ path: "uploads/2026/11/27/x-1795796855366.pdf", name: "مرسوم رقم 2.22.431", language: "AR", lawNumber: "2.22.431 ", lawType: "مرسوم", date: d("2023-03-09"), uploadedAt: d("2026-11-27"), seenAt })
    expect(consolidated).toMatchObject({ type: "act", name: "decret", number: "2.22.431", language: "ar", status: "identity-pending", pending: "date,work" })
})

test("titles give their own number, not a cited one's punctuation", () => {
    expect(numberFromTitle("Circulaire n° 5/G/2022 relative")).toBe("5/G/2022")
    expect(numberFromTitle("مرسوم رقم 2.22.431 صادر في")).toBe("2.22.431")
    expect(numberFromTitle("Rapport annuel")).toBeNull()
    expect(numberFromTitle(null)).toBeNull()
})

test("the hash: the same facts hash the same, any column change moves it", () => {
    const a = ofDecisionRow({ sourceId: 1, instance: 4, specialty: 100, number: "1/26", date: d("2026-01-01"), seenAt })
    const b = ofDecisionRow({ sourceId: 1, instance: 4, specialty: 100, number: "1/26", date: d("2026-01-01"), seenAt })
    expect(a.hash).toBe(b.hash)
    const { hash: _, ...rest } = a
    expect(hashOf({ ...rest, seenAt: new Date("2026-12-09T00:00:00Z") })).not.toBe(a.hash)
    const row: Registered = identify({
        kind: "decision", key: "1", source: "s", classification: null, language: "ar", date: null, version: null, number: null, title: null, url: null, file: null, seenAt: null,
    })
    expect(row.status).toBe("type-unknown")
})
