import assert from "node:assert/strict"
import { test } from "node:test"
import { articles, elementOf, pick, words } from "./articles.ts"

const ACT = `<akomaNtoso><act><preamble><p>Vu la loi n° 9-88 ;</p></preamble><body>
<chapter eId="chp_1"><num>Chapitre premier</num><heading>Dispositions g&#233;n&#233;rales</heading>
<article eId="art_1"><num>Article premier</num><paragraph eId="art_1__para_1"><content><p>Les soci&#233;t&#233;s tiennent une comptabilit&#233; &amp; des registres.</p></content></paragraph></article>
<article eId="art_2"><num>Article 2</num><heading>Seuils</heading><content><p>Le chiffre d'affaires annuel est fix&#xE9; &#224; 500000 dirhams.</p>
<quotedStructure><article eId="art_2__qstr_1__art_7"><num>Article 7</num><content><p>Texte cit&#233;.</p></content></article></quotedStructure></content></article>
</chapter>
<article eId="art_3"><num>Article 3</num><content><p>Le pr&#233;sent d&#233;cret est publi&#233; au Bulletin officiel.</p></content></article>
</body></act></akomaNtoso>`

test("an act is cut by its own articles, the quoted ones staying inside the article that quotes them", () => {
    const cut = articles(ACT)
    assert.deepEqual(cut.map((entry) => entry.eId), ["art_1", "art_2", "art_3"])
    assert.deepEqual(cut.map((entry) => entry.label), ["Article premier", "Article 2", "Article 3"])
    assert.equal(cut[0]!.text, "Article premier Les sociétés tiennent une comptabilité & des registres.")
    assert.match(cut[1]!.text, /fixé à 500000 dirhams\. Article 7 Texte cité\.$/)
})

test("an element is found by its eId, whatever it is - and an attachment's by either spelling", () => {
    assert.equal(elementOf(ACT, "art_1__para_1")?.text, "Les sociétés tiennent une comptabilité & des registres.")
    assert.equal(elementOf(ACT, "chp_1")?.label, "Chapitre premier")
    assert.match(elementOf(ACT, "chp_1")!.text, /Article 2 Seuils/)
    assert.equal(elementOf(ACT, "att_1__art_3")?.label, "Article 3")
    assert.equal(elementOf(ACT, "art_9"), null)
    assert.equal(elementOf(ACT, "art_.*"), null)
})

test("the words come out of the tags, entities read", () => {
    assert.equal(words("<p>a&lt;b <b>&amp;</b>\n c&#233;&nbsp;</p>"), "a<b & cé&nbsp;")
})

test("all the articles are shown when they fit; else the ones holding the question's words, in the act's order", () => {
    const cut = articles(ACT)
    assert.deepEqual(pick(cut, "anything", 10_000, 10).map((entry) => entry.eId), ["art_1", "art_2", "art_3"])
    assert.deepEqual(pick(cut, "publié au Bulletin, quels registres ?", 10_000, 2).map((entry) => entry.eId), ["art_1", "art_3"])
    assert.deepEqual(pick(cut, "le chiffre d'affaires", 120, 3).map((entry) => entry.eId), ["art_2"])
    // Nothing matches: the act's opening, not nothing.
    assert.deepEqual(pick(cut, "zzzz", 10_000, 1).map((entry) => entry.eId), ["art_1"])
})
