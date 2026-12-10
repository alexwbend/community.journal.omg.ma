import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expressionOrNull, hashOf, identityOf, keyOf } from "."

// The act the akn examples carry: a dahir published in the Arabic edition of 6291.
const example = readFileSync(join(import.meta.dir, "../akn/examples/6291-1.xml"), "utf8")

test("a stored act reads into the FRBR spine", () => {
    expect(identityOf(example)).toEqual({
        work: "/akn/ma/act/dahir/2014-08-22/1-14-146",
        expression: "/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15",
        language: "ar",
        version: "2014-09-15",
        manifestation: "/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15.akn",
        key: "akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15.akn",
    })
})

test("the lake key is the manifestation IRI without its leading slash", () => {
    expect(keyOf("/akn/ma/act/loi/2014-08-22/81-14/fra@")).toBe("akn/ma/act/loi/2014-08-22/81-14/fra@.akn")
    expect(keyOf("/akn/ma/act/loi/2014-08-22/81-14/fra@", "html")).toBe("akn/ma/act/loi/2014-08-22/81-14/fra@.html")
})

test("the hash is the bytes', stable", () => {
    expect(hashOf(example)).toBe(hashOf(example))
    expect(hashOf(example)).toMatch(/^[0-9a-f]{64}$/)
})

test("an act with no identity yields no expression", () => {
    expect(expressionOrNull(example)).toBe("/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15")
    expect(expressionOrNull("<akomaNtoso/>")).toBeNull()
})

function act(work: string, expression: string, extra = ""): string {
    return `<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0">
<meta><identification source="#x">
<FRBRWork><FRBRthis value="${work}/!main"/><FRBRuri value="${work}"/></FRBRWork>
<FRBRExpression><FRBRthis value="${expression}/!main"/><FRBRuri value="${expression}"/></FRBRExpression>
${extra}
</identification></meta></akomaNtoso>`
}

const work = "/akn/ma/act/loi/2014-08-22/81-14"

test("an act with no FRBRWork is refused", () => {
    expect(() => identityOf("<akomaNtoso/>")).toThrow(/FRBRWork/)
})

test("a work outside the vocabulary is refused", () => {
    expect(() => identityOf(act("/akn/ma/act/statute/2014-08-22/81-14", "/akn/ma/act/statute/2014-08-22/81-14/ara@2014-09-15"))).toThrow(/not a Work IRI/)
})

test("an expression under another work is refused", () => {
    expect(() => identityOf(act(work, "/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15"))).toThrow(/not under work/)
})

test("an undeclared language is refused", () => {
    expect(() => identityOf(act(work, `${work}/deu@2014-09-15`))).toThrow(/undeclared language/)
})

test("a malformed version is refused", () => {
    expect(() => identityOf(act(work, `${work}/ara@2014-9-15`))).toThrow(/malformed version/)
})

test("FRBRlanguage disagreeing with the expression is refused", () => {
    const xml = act(work, `${work}/ara@2014-09-15`).replace("</FRBRExpression>", '<FRBRlanguage language="fra"/></FRBRExpression>')
    expect(() => identityOf(xml)).toThrow(/FRBRlanguage/)
})

test("a manifestation that is not the act's Akoma Ntoso one is refused", () => {
    expect(() => identityOf(act(work, `${work}/ara@2014-09-15`, `<FRBRManifestation><FRBRuri value="${work}/ara@2014-09-15.html"/></FRBRManifestation>`))).toThrow(/disagrees/)
})
