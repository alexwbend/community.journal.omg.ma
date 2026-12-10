import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS, kindOf } from "./classify.ts";

test("the French instruments", () => {
    assert.equal(kindOf({ title: "Loi n° 103-12 relative aux établissements de crédit" }), "law");
    assert.equal(kindOf({ title: "Décret n° 2-14-1 portant application de la loi bancaire" }), "decree");
    assert.equal(kindOf({ title: "Dahir n° 1-05-178 promulgant la loi 34-03" }), "decree");
    assert.equal(kindOf({ title: "Arrêté du ministre des finances n° 123-15" }), "order");
    assert.equal(kindOf({ title: "Circulaire n° 5/W/2025 relative au dispositif de contrôle interne" }), "circular");
    assert.equal(kindOf({ title: "Instruction n° 4 aux établissements de paiement" }), "instruction");
    assert.equal(kindOf({ title: "Décision n° 12-2026 portant agrément d'un établissement" }), "authorization");
    assert.equal(kindOf({ title: "Décision n° 7-2026 prononçant une sanction à l'encontre de la banque" }), "sanction");
    assert.equal(kindOf({ title: "Décision n° 3-2026" }), "decision");
});

test("the Arabic instruments", () => {
    assert.equal(kindOf({ title: "قانون رقم 103.12 المتعلق بمؤسسات الائتمان" }), "law");
    assert.equal(kindOf({ title: "ظهير شريف رقم 1.05.178 بتنفيذ القانون 34.03" }), "decree");
    assert.equal(kindOf({ title: "منشور رقم 5/و/2025 حول المراقبة الداخلية" }), "circular");
    assert.equal(kindOf({ title: "تعليمات رقم 4 لمؤسسات الأداء" }), "instruction");
    assert.equal(kindOf({ title: "قرار رقم 12-2026 بشأن الترخيص لمؤسسة" }), "authorization");
    assert.equal(kindOf({ title: "قرار وزاري رقم 123-15" }), "order");
    assert.equal(kindOf({ title: "بلاغ صحفي حول الاجتماع السنوي" }), "press");
    assert.equal(kindOf({ title: "تقرير سنوي 2025" }), "report");
});

test("the English words", () => {
    assert.equal(kindOf({ title: "Circular on internal control" }), "circular");
    assert.equal(kindOf({ title: "Guidelines on liquidity risk" }), "instruction");
    assert.equal(kindOf({ title: "Press release: annual results" }), "press");
});

test("priority: what the reader acts on wins over the instrument", () => {
    // A decision that sanctions is a sanction; a decision that grants is an authorization.
    assert.equal(kindOf({ title: "Décision de sanction n° 4" }), "sanction");
    assert.equal(kindOf({ title: "Décision portant autorisation d'exercice" }), "authorization");
    // A consultation about a draft law is a consultation, not a law.
    assert.equal(kindOf({ title: "Consultation publique sur un projet de loi bancaire" }), "consultation");
    // A circular that mentions a law stays a circular.
    assert.equal(kindOf({ title: "Circulaire relative à la loi bancaire" }), "circular");
});

test("folding: accents, harakat and tatweel do not decide", () => {
    assert.equal(kindOf({ title: "DÉCISION N° 3-2026" }), "decision");
    assert.equal(kindOf({ title: "قَـرَار رقم 3-2026" }), "decision");
    assert.equal(kindOf({ title: "ARRÊTÉ n° 12" }), "order");
});

test("the section speaks when the title does not", () => {
    assert.equal(kindOf({ title: "Document 123", section: "communiques" }), "communique");
    assert.equal(kindOf({ title: "Document 123", section: "sanctions" }), "sanction");
});

test("the opening text speaks only when the title and section do not", () => {
    assert.equal(kindOf({ title: "Document 123", text: "DÉCISION N° 9-2026 ... le gouverneur ..." }), "decision");
    // A body that cites a law does not make the document a law when the title already says.
    assert.equal(kindOf({ title: "Rapport annuel", text: "Vu la loi n° 103-12 ..." }), "report");
    // Only the opening counts: a law cited deep in a long text is not the document's kind.
    assert.equal(kindOf({ title: "Document 123", text: `${"x ".repeat(700)}loi` }), "other");
});

test("nothing said is other, and every kind is in the list", () => {
    assert.equal(kindOf({ title: "Note aux correspondants" }), "other");
    assert.equal(kindOf({ title: "" }), "other");
    assert.deepEqual(
        [...new Set([kindOf({ title: "loi" }), kindOf({ title: "منشور" }), kindOf({ title: "" })])].every((kind) => KINDS.includes(kind)),
        true,
    );
});
