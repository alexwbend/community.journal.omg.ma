// Tests for the relevance rules (services/regulators/matching.ts): node:test, no dependency
// beyond tsx, which the repo already has.
//
//   npm test
import assert from "node:assert/strict"
import { test } from "node:test"
import { digest, fold, matchedKeywords, matches, score, within } from "./matching.ts"

const bam = { portal: "bam.ma", title: "Décision n° 12/2026 relative aux banques participatives", section: "decisions", date: new Date("2026-12-06T00:00:00Z") }
const ammc = { portal: "ammc.ma", title: "Communiqué sur la cybersécurité des établissements", section: "communiques", date: new Date("2026-11-20T00:00:00Z") }
const arabic = { portal: "bam.ma", title: "قَرَارُ الْبَنْكِ الْمَغْرِبِيِّ بِشَأْنِ الْبُنُوكِ", section: "تعاميم", date: new Date("2026-12-05T00:00:00Z") }
const now = new Date("2026-12-10T00:00:00Z")

test("fold drops Arabic harakat and Latin accents alike", () => {
    assert.equal(fold("الْبُنُوك"), fold("البنوك"))
    assert.equal(fold("Décision"), "decision")
    assert.equal(fold("  a   b "), "a b")
    assert.equal(fold("بـنك"), "بنك")
})

test("an empty watchlist matches every document", () => {
    assert.ok(matches({}, bam))
    assert.ok(matches({ portal: null, sections: [], keywords: [] }, ammc))
})

test("the portal is a hard filter", () => {
    assert.ok(matches({ portal: "bam.ma" }, bam))
    assert.ok(!matches({ portal: "ammc.ma" }, bam))
})

test("sections match case-insensitively and in Arabic", () => {
    assert.ok(matches({ sections: ["Decisions"] }, bam))
    assert.ok(!matches({ sections: ["communiques"] }, bam))
    assert.ok(matches({ sections: ["تعاميم"] }, arabic))
    assert.ok(!matches({ sections: ["تعاميم"] }, { ...arabic, section: null }))
})

test("any keyword is enough, and keywords match folded titles", () => {
    const watchlist = { keywords: ["banques", "cybersécurité"] }
    assert.ok(matches(watchlist, bam))
    assert.deepEqual(matchedKeywords(watchlist, bam.title), ["banques"])
    assert.ok(matches(watchlist, ammc))
    assert.ok(!matches({ keywords: ["assurance"] }, bam))
    assert.ok(matches({ keywords: ["البنوك"] }, arabic))
    assert.ok(!matches({ keywords: ["البنوك"] }, { ...arabic, title: "قرار آخر" }))
})

test("criteria combine: portal and keyword both hold", () => {
    assert.ok(!matches({ portal: "ammc.ma", keywords: ["banques"] }, bam))
    assert.ok(matches({ portal: "bam.ma", keywords: ["banques"] }, bam))
})

test("score counts matched keywords and a section hit", () => {
    assert.equal(score({}, bam), 0)
    assert.equal(score({ keywords: ["banques", "participatives", "assurance"] }, bam), 2)
    assert.equal(score({ sections: ["decisions"], keywords: ["banques"] }, bam), 2)
    assert.equal(score({ portal: "ammc.ma" }, bam), 0)
})

test("within keeps the window by date, else seenAt, and drops the undated", () => {
    const seen = { portal: "anrt.ma", title: "x", seenAt: new Date("2026-12-08T00:00:00Z") }
    const undated = { portal: "anrt.ma", title: "y" }
    const kept = within([bam, ammc, seen, undated], 7, now)
    assert.deepEqual(kept.map((document) => document.title), [bam.title, seen.title])
})

test("digest groups by portal, counts changes, and sorts", () => {
    const changed = { ...bam, changedAt: new Date("2026-12-02T00:00:00Z") }
    const result = digest([bam, changed, ammc], 7, now)
    assert.equal(result.days, 7)
    // ammc (2026-11-20) is outside the 7-day window that ends at `now`.
    assert.deepEqual(result.portals, [{ portal: "bam.ma", total: 2, changed: 1, latest: new Date("2026-12-06T00:00:00Z") }])
})

test("digest leaves out the documents outside the window", () => {
    assert.deepEqual(digest([ammc], 7, now).portals, [])
})
