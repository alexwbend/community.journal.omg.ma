// The parsers on what courdescomptes.ma actually served (fixtures next to this file, trimmed
// from the live pages on 2026-12-10): the listing's entries, the two link shapes a publication
// page uses for its files, and what the corpus leaves out. No network, no database.
//
//   bun test sources/courdescomptes.ma/portal.test.ts
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { parseDate, parseFiles, parseListing } from "./portal"

function fixture(name: string): string {
    return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
}

describe("the listing's dates", () => {
    test("reads the French abbreviations the site prints", () => {
        expect(parseDate("08 Déc. 2026")).toEqual(new Date(Date.UTC(2026, 11, 8)))
        expect(parseDate("27 Août. 2018")).toEqual(new Date(Date.UTC(2018, 7, 27)))
        expect(parseDate("01 Juin. 2008")).toEqual(new Date(Date.UTC(2008, 5, 1)))
    })

    test("gives nothing for a date it cannot read", () => {
        expect(parseDate("nonsense")).toBeUndefined()
        expect(parseDate("08 Xxx. 2026")).toBeUndefined()
    })
})

describe("the /publications/ listing", () => {
    const entries = parseListing(fixture("listing.html"))

    test("reads every entry: its page, title, category and date", () => {
        expect(entries.length).toBe(2)
        expect(entries[0]).toEqual({
            url: "https://www.courdescomptes.ma/publication/la-cour-des-comptes-publie-son-rapport-annuel-au-titre-de-2025-2026/",
            title: "Rapport annuel de la Cour des comptes au titre de 2025-2026",
            section: "Rapport annuel",
            date: new Date(Date.UTC(2026, 11, 8)),
        })
        expect(entries[1]!.title).toBe("Rapport annuel de la Cour des comptes au titre des années 2016 et 2017")
        expect(entries[1]!.date).toEqual(new Date(Date.UTC(2018, 7, 27)))
    })
})

describe("a publication page's files", () => {
    const publication = {
        url: "https://www.courdescomptes.ma/publication/x/",
        title: "X",
        section: "Rapport thématique",
        date: new Date(Date.UTC(2023, 10, 29)),
    }
    const files = parseFiles(fixture("publication.html"), publication)

    test("reads both link shapes: the gdoc icon handlers and plain anchors", () => {
        expect(files.map((file) => file.title)).toEqual(["Rapport-AR", "Synthèse -FR", "arabe"])
        expect(files.map((file) => file.id)).toEqual([
            "/wp-content/uploads/2023/10/تقرير-موضوعاتي-حول-الجهوية-المتقدمة.pdf",
            "/wp-content/uploads/2023/10/Synthese-Regionalisation-fr.pdf",
            "/wp-content/uploads/2023/10/خلاصة-التقرير.pdf",
        ])
    })

    test("carries the publication's section and date onto each file", () => {
        for (const file of files) {
            expect(file.section).toBe("Rapport thématique")
            expect(file.date).toEqual(publication.date)
            expect(file.url.startsWith("https://www.courdescomptes.ma/")).toBe(true)
        }
    })

    test("keeps only the institution's own PDFs, once", () => {
        const html = `
            <h2 class="h1">Rapport</h2>
            <span onclick="open_doc('https://www.courdescomptes.ma/wp-content/uploads/2024/01/rapport.pdf');"></span>
            <a href="https://www.courdescomptes.ma/wp-content/uploads/2024/01/rapport.pdf">le même fichier</a>
            <a href="https://www.sgg.gov.ma/BO/FR/2024/BO_1_Fr.pdf">le Bulletin officiel</a>
            <a href="https://www.courdescomptes.ma/wp-content/uploads/2024/01/annexe.zip">annexe</a>
        `
        const only = parseFiles(html, publication)
        expect(only.map((file) => file.id)).toEqual(["/wp-content/uploads/2024/01/rapport.pdf"])
        expect(only[0]!.title).toBe("Rapport")
    })
})
