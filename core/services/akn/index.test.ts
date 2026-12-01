// The gate on small documents: the walk, the words, the two ways of fidelity — the molecules
// check.py scored digits.solutions' 28 documents with. Schema validation itself runs on the seed
// (the real documents); a unit-sized act that satisfies the whole OASIS schema is not worth
// writing here — only the plumbing that calls xmllint and reads its verdict.
//
//   bun test services/akn
import { expect, test } from "bun:test"
import { checkAct, documentParts, matchingSize, validate, wordsOf } from "."

test("words: page markers and table syntax out, harakat and tatweel out", () => {
    expect(wordsOf("الحمد لله [page 12]\n<br/> وحدهـ ﻻ".replace(/ﻻ/g, "لا"))).toEqual(["الحمد", "لله", "وحده", "لا"] .filter(Boolean))
    expect(wordsOf("| المادة | الحكم |\n|---|---|\n| 1 | قرار |")).toEqual(["المادة", "الحكم", "1", "قرار"])
    expect(wordsOf("1.19.125 رقم 63/ق/2021")).toEqual(["1.19.125", "رقم", "63/ق/2021"])
})

test("the walk: meta and preface left out, entities decoded, articles and refs counted", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0">
<act><meta><proprietary><bo:page>574</bo:page>صفحة</proprietary></meta>
<preface><p><docTitle>من الفهرس</docTitle></p></preface>
<preamble><p>بمقتضى &amp; الظهور أنظر</p></preamble>
<body><article eId="1"><num>المادة الأولى</num><content><p>حكم &quot;المادة&quot; <ref href="#x">نص</ref> آخر</p></content></article>
<article eId="2"><content><p>ثانيا</p></content></article></body></act></akomaNtoso>`
    const parts = documentParts(xml)
    expect(parts.words).toEqual(["بمقتضى", "الظهور", "أنظر", "المادة", "الأولى", "حكم", "المادة", "نص", "آخر", "ثانيا"])
    expect(parts.articles).toBe(2)
    expect(parts.refs).toBe(1)
})

test("fidelity both ways: difflib's matching blocks, nothing dropped and nothing added", () => {
    const number = [..."بمقتضى الظير الشريف وفي القانون".replace("الظير", "الظهير").split(" ")]
    expect(matchingSize(number, [...number])).toBe(number.length)
    // A word kept out and a word let in: five of seven match, one of six comes from the source.
    const source = "تفرض الشركة المغربية على أهلها ضم بعض"
    const act = `<act><body><p>تفرض الشركة المغربية على أهلها بها</p></body></act>`
    const checked = checkAct(source, act)
    expect(checked.words).toEqual({ source: 7, document: 6 })
    expect(checked.fidelity).toBe(71.4)
    expect(checked.precision).toBe(83.3)
})

test("validity: xmllint's verdict and its errors are read back", () => {
    const verdict = validate("<act><content>نص</content></act>")
    expect(verdict.valid).toBe(false)
    expect(verdict.error).not.toBeNull()
})
