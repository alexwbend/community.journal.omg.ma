// The bills pass's parser and key layout, on what sgg.gov.ma actually served (fixtures/
// next to this file, trimmed from the live pages on 2026-12-08): the four listings a pass
// reconciles, the shapes each of them serves, and the storage keys they produce. No network,
// no database — the parsers are pure functions of the markup.
//
//   bun test sources/sgg.gov.ma/bills.test.ts
import { describe, expect, test } from "bun:test"
import { parseLegislation, parseWork, type Listed } from "./bills"
import { readFileSync } from "node:fs"
import { key, place } from "./legislation"

function fixture(name: string): string {
    return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
}

const by = (entries: Listed[], kind: Listed["kind"]) => entries.filter((entry) => entry.kind === kind)
const paths = (entries: Listed[]) => entries.map((entry) => entry.path)

describe("the Legislation page", () => {
    const entries = parseLegislation(fixture("legislation.html"))

    test("parses its four listings: parliament whole, the register, the impact studies", () => {
        expect(entries.length).toBe(38)
        expect(by(entries, "parliament").length).toBe(29) // the real tab, all its bills
        expect(by(entries, "government").length).toBe(7)
        expect(by(entries, "impact").length).toBe(2)
    })

    test("never enters the public-consultation tab between them", () => {
        expect(entries.some((entry) => entry.path.includes("AvantProjet"))).toBe(false)
        expect(entries.some((entry) => entry.path === "/Portals/0/AvantProjet/296/Avp_loi_065.26.pdf")).toBe(false)
    })

    const government = by(entries, "government")

    test("keeps the register's dates", () => {
        const both = government.find((entry) => entry.path.endsWith("Accord_Turquie_Ar.pdf"))!
        expect(both.governmentCouncilAt?.toISOString()).toBe("2012-04-12T00:00:00.000Z")
        expect(both.ministerialCouncilAt?.toISOString()).toBe("2012-05-10T00:00:00.000Z")
        const none = government.find((entry) => entry.path.endsWith("109-12.pdf"))!
        expect(none.ministerialCouncilAt).toBeNull() // the register writes "___"
        const placeholder = government.find((entry) => entry.path.endsWith("projet_loi_13.21.pdf"))!
        expect(placeholder.governmentCouncilAt).toBeNull() // the register writes 01.01.0001
    })

    test("takes one entry per document of a register row, shared title", () => {
        const treaty = government.filter((entry) => entry.path.includes("Accord_ST.EP_ar.pdf") || entry.path.endsWith("Accord__ar.pdf"))
        expect(treaty.length).toBe(2)
        expect(new Set(treaty.map((entry) => entry.title)).size).toBe(1)
        expect(new Set(treaty.map((entry) => [entry.governmentCouncilAt, entry.ministerialCouncilAt].toString())).size).toBe(1)
    })

    test("resolves the listing's links against the site, cache-buster kept in url", () => {
        const http = government.find((entry) => entry.path.endsWith("Projet_loi_34.13_Ar.pdf"))!
        expect(http.url).toBe("https://www.sgg.gov.ma/Portals/1/lois/Projet_loi_34.13_Ar.pdf")
        const vered = government.find((entry) => entry.path.includes("Accord_ST.EP_ar.pdf"))!
        expect(vered.path).toBe("/Portals/1/lois/Accord_ST.EP_ar.pdf")
        expect(vered.url).toBe("https://www.sgg.gov.ma/Portals/1/lois/Accord_ST.EP_ar.pdf?ver=2017-06-29-144148-157")
    })

    test("keeps DNN's /LinkClick.aspx redirect, the query that names the file", () => {
        const redirected = government.find((entry) => entry.path.startsWith("/LinkClick.aspx"))!
        expect(redirected.path).toBe("/LinkClick.aspx?fileticket=2tIRX9qGvNE%3d&portalid=1")
        expect(redirected.title).toContain("مشروع قانون رقم 35.13")
    })

    test("decodes the markup's entities in titles", () => {
        const nbsp = by(entries, "parliament").find((entry) => entry.path.endsWith("projet_loi_01.26.pdf"))!
        expect(nbsp.title).toBe(
            "مشروع قانون رقم 01.26 الموافق بموجبه على اتفاق بين حكومة المملكة المغربية والشبكة الإفريقية لهيئات الأمن السيبراني بشأن إنشاء مركز الدعم والتنسيق الإقليمي للاستجابة للحوادث السيبرانية في المغرب، الموقع بمراكش في 14 أبريل 2025 المودع بتاريخ 5 يونيو 2026",
        )
    })
})

describe("the governmental-work page", () => {
    const entries = parseWork(fixture("travailgouvernemental.html"))

    test("takes one entry per meeting's order of business, at the meeting's date", () => {
        expect(entries.length).toBe(5)
        expect(paths(entries)).toEqual([
            "/Portals/1/conseil_gouvernement/oj/2026/OJ_CG_10122026.pdf",
            "/Portals/1/conseil_gouvernement/oj/2026/OJ_CG_19.11.2026.pdf",
            "/Portals/1/conseil_gouvernement/oj/2026/OJ_CG_26.11.2026.pdf",
            "/Portals/1/conseil_gouvernement/OJ/2017/OJ_04.05.2017.pdf",
            "/LinkClick.aspx?fileticket=BNcmpeGWAe0%3d&tabid=158&portalid=1&mid=2597",
        ])
        expect(entries.map((entry) => entry.governmentCouncilAt?.toISOString().slice(0, 10))).toEqual([
            "2026-12-10",
            "2026-11-19",
            "2026-11-26",
            "2017-05-04",
            "2025-10-09",
        ])
        expect(entries.map((entry) => entry.ministerialCouncilAt)).toEqual([null, null, null, null, null])
    })

    test("titles the order of business by the page's own words, not the download link", () => {
        expect(entries[0]!.title).toBe("جدول أعمال مجلس الحكومة 10.12.2026")
    })

    test("does not take the meeting statement the rows carry in their third column", () => {
        expect(entries.some((entry) => entry.url.includes("crcg") || entry.url.includes("CR_CG"))).toBe(false)
        const vered = entries.find((entry) => entry.path.endsWith("OJ_CG_19.11.2026.pdf"))!
        expect(vered.url).toBe("https://www.sgg.gov.ma/Portals/1/conseil_gouvernement/oj/2026/OJ_CG_19.11.2026.pdf?ver=IJ041-lN6DmNxJKgzZJ6eA%3d%3d")
    })
})

describe("the storage keys", () => {
    test("live under bills/, where no edition's ar/ or fr/ key can reach", () => {
        expect(key("parliament", "/Portals/1/PL/Projet_loi_05.26.pdf")).toBe("bills/parliament/Portals/1/PL/Projet_loi_05.26.pdf")
        expect(key("government", "/Portals/1/lois/PAccord_ Maroc-Monténégro.pdf")).toBe(
            "bills/government/Portals/1/lois/PAccord_%20Maroc-Mont%C3%A9n%C3%A9gro.pdf",
        )
        expect(key("government", "/LinkClick.aspx?fileticket=2tIRX9qGvNE%3d&portalid=1")).toBe(
            "bills/government/LinkClick.aspx%3Ffileticket%3D2tIRX9qGvNE%253d%26portalid%3D1",
        )
        for (const kind of ["parliament", "government", "impact", "council"] as const) {
            expect(key(kind, "/Portals/1/lois/x.pdf").startsWith(`bills/${kind}/`)).toBe(true)
        }
    })

    test("path identity drops the cache-buster, LinkClick keeps its file", () => {
        const vered = place("/Portals/1/lois/Accord__ar.pdf?ver=2017-06-29-144148-157")
        expect(vered.path).toBe("/Portals/1/lois/Accord__ar.pdf")
        const redirected = place("https://sgg.gov.ma/LinkClick.aspx?fileticket=BNcmpeGWAe0%3d&tabid=158&portalid=1&mid=2597")
        expect(redirected.path).toBe("/LinkClick.aspx?fileticket=BNcmpeGWAe0%3d&tabid=158&portalid=1&mid=2597")
        expect(redirected.url).toBe("https://sgg.gov.ma/LinkClick.aspx?fileticket=BNcmpeGWAe0%3d&tabid=158&portalid=1&mid=2597")
    })
})
