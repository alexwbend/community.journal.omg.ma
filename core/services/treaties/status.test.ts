// The treaty status table's contracts (services/treaties/status.ts): a record with no dated
// fact must say why it is unknown, an unknown status is never in force, and an entry of the
// corpus links to its treaty by text number, then title.
import { expect, test } from "bun:test"
import { approvalLink, isInForce, load, validate, type Treaty } from "./status"

const treaty = (fields: Partial<Treaty> = {}): Treaty => ({ id: "example-2000", title: "An example treaty", events: [], ...fields })

test("a record with no event must carry an explicit unknown", () => {
    expect(validate(treaty())).toContain("example-2000: no event and no unknown reason (a status is never inferred)")
    expect(validate(treaty({ unknown: { reason: "MFA publishes no register", source: "checked 2026-12-08" } }))).toEqual([])
})

test("every event is a known kind, dated and sourced", () => {
    const record = treaty({ events: [{ kind: "in-force", date: "2001-02-03", source: "treaties.un.org/…" }] })
    expect(validate(record)).toEqual([])
    expect(validate(treaty({ events: [{ kind: "in-force", date: "3 February 2001", source: "x" }] }))).toHaveLength(1)
    expect(validate(treaty({ events: [{ kind: "in-force", date: "2001-02-03", source: "" }] }))).toHaveLength(1)
})

test("an unknown status is not in force, and a denunciation after entry into force ends it", () => {
    expect(isInForce(treaty())).toBe(false)
    expect(isInForce(treaty({ events: [{ kind: "signed", date: "2000-01-01", source: "x" }] }))).toBe(false)
    expect(isInForce(treaty({ events: [{ kind: "in-force", date: "2001-02-03", source: "x" }] }))).toBe(true)
    expect(
        isInForce(
            treaty({
                events: [
                    { kind: "in-force", date: "2001-02-03", source: "x" },
                    { kind: "denunciation", date: "2004-05-06", source: "x" },
                ],
            }),
        ),
    ).toBe(false)
})

test("an entry links to its treaty by text number first, then title", () => {
    const table = [
        treaty({ id: "by-number", approvalTextNumber: "1.19.125" }),
        treaty({ id: "by-title", approvalTitle: "Loi portant approbation de l'exemple" }),
    ]
    expect(approvalLink({ textNumber: "1.19.125" }, table)?.id).toBe("by-number")
    expect(approvalLink({ textNumber: null, title: "Loi portant approbation de l'exemple" }, table)?.id).toBe("by-title")
    expect(approvalLink({ textNumber: "9.99.999", title: "something else" }, table)).toBeNull()
})

test("the table parses as a list of records", () => {
    const table = load("treaties:\n  - id: a-2000\n    title: A\n    unknown: { reason: no register }\n")
    expect(table).toHaveLength(1)
    expect(table[0]!.id).toBe("a-2000")
    expect(load("")).toEqual([])
})
