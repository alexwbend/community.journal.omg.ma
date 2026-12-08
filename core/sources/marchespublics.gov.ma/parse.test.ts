// The listing parser against the shapes the portal serves today: real excerpts of the page as
// fetched on 2026-12-08 (the Veille juridique & réglementaire page, kept verbatim, tabs and
// entities included), and the shapes it must refuse. When the portal changes the page, a failing
// test here is the parser's first telling of it — which is the point of parsing narrowly.
import { describe, expect, test } from "bun:test"
import { parseListing } from "./parse"

// The page's own intro section, and the first section after it, "Décret relatif aux marchés publics
// et leurs arrêtés d'application", truncated after its first entry: three versions of one document.
const intro = `
					<div class="main-title">
						<h2> Veille juridique &amp; réglementaire </h2>
						<div class="title-bg"></div>
					</div>
					<div class="bloc">
						<div class="content">
							<p> </p><p>La présente rubrique a pour vocation non seulement de mutualiser la connaissance juridique et réglementaire liée à la commande publique entre les différents intervenants dans ce domaine, mais aussi d’en assurer une veille juridique...</p> <p></p>
						</div>
					</div>
`

const decret = `
							<div class="main-title">
							<h2>Décret relatif aux marchés publics et leurs arrêtés d’application </h2>
								<div class="title-bg"></div>
							</div>
							<div class="bloc">
								<div class="title-bg"></div>
								<div class="content">
									 <p><img src="themes/puce.gif" width="8" height="11" class="puce" alt="-">&nbsp;Décret n°&nbsp;n°&nbsp;2-22-431 du 15 chaabane 1444 (8 mars 2023) relatif aux marchés publics <a href="download/pdf/decret_des_marches_publics_version_arabe.pdf" class="spip_in" type="application/pdf">Version.Ar</a>  <a href="download/pdf/decret_des_marches_publics_version_francaise.pdf" class="spip_in" type="application/pdf">Version.Fr</a>  <a href="download/pdf/Decree_Public_procurement_ENG_version.pdf" class="spip_in" type="application/pdf">Version.En</a></p>
`

// The "Cahiers de charge" section, truncated after its second entry: the entry's links are two
// versions of one file, the rectificatif lists its French version alone.
const cahiers = `
						   <div class="main-title">
							<h2>Cahiers de charge</h2>
								<div class="title-bg"></div>
							</div>
							<div class="bloc">
								<div class="title-bg"></div>
								<div class="content">
									 <p><img src="themes/puce.gif" width="8" height="11" class="puce" alt="-">&nbsp;Décret n°&nbsp;2-01-2332 du 04-06-2002 approuvant le cahier des clauses administratives générales applicables aux marchés de services portant sur les prestations d’études et de maîtrise d’œuvre passés pour le compte de l’Etat. B.O. n°&nbsp;5010 du 06-06-2002. <a href="download/pdf/2-01-2332-ar.pdf" class="spip_in" type="application/pdf">Version.Ar</a>  <a href="download/pdf/2-01-2332-fr.pdf" class="spip_in" type="application/pdf">Version.Fr</a></p>
<p><img src="themes/puce.gif" width="8" height="11" class="puce" alt="-">&nbsp;Rectificatif du décret n°&nbsp;2-01-2332 du 4 juin 2002 approuvant le cahier des clauses administratives générales applicables aux marchés de services portant sur les prestations d’études et de maîtrise d’œuvre passés pour le compte de l’Etat). B.O. n°&nbsp;5040 du 19-09-2002.  <a href="download/pdf/rectificatif_2-01-2332-fr.pdf" class="spip_in" type="application/pdf">Version.Fr</a></p>
`

test("the page as the portal serves it: sections, entries, files", () => {
    const listings = parseListing(intro + decret + cahiers)

    // the intro's prose lists no document, so the three entries are the décret's, the cahier's,
    // the cahier's rectificatif
    expect(listings).toHaveLength(3)

    expect(listings[0]).toMatchObject({
        section: "Décret relatif aux marchés publics et leurs arrêtés d’application",
        position: 1,
        title: "Décret n° n° 2-22-431 du 15 chaabane 1444 (8 mars 2023) relatif aux marchés publics",
    })
    expect(listings[0]!.files).toEqual([
        { name: "decret_des_marches_publics_version_arabe", language: "ar", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/decret_des_marches_publics_version_arabe.pdf" },
        { name: "decret_des_marches_publics_version_francaise", language: "fr", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/decret_des_marches_publics_version_francaise.pdf" },
        { name: "Decree_Public_procurement_ENG_version", language: "en", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/Decree_Public_procurement_ENG_version.pdf" },
    ])

    expect(listings[1]).toMatchObject({
        section: "Cahiers de charge",
        position: 1,
        title:
            "Décret n° 2-01-2332 du 04-06-2002 approuvant le cahier des clauses administratives générales applicables aux marchés de services portant sur les prestations d’études et de maîtrise d’œuvre passés pour le compte de l’Etat. B.O. n° 5010 du 06-06-2002.",
    })
    expect(listings[1]!.files).toEqual([
        { name: "2-01-2332-ar", language: "ar", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/2-01-2332-ar.pdf" },
        { name: "2-01-2332-fr", language: "fr", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/2-01-2332-fr.pdf" },
    ])

    expect(listings[2]).toMatchObject({
        section: "Cahiers de charge",
        position: 2,
        title:
            "Rectificatif du décret n° 2-01-2332 du 4 juin 2002 approuvant le cahier des clauses administratives générales applicables aux marchés de services portant sur les prestations d’études et de maîtrise d’œuvre passés pour le compte de l’Etat). B.O. n° 5040 du 19-09-2002.",
    })
    expect(listings[2]!.files).toEqual([
        { name: "rectificatif_2-01-2332-fr", language: "fr", url: "https://www.marchespublics.gov.ma/pmmp/download/pdf/rectificatif_2-01-2332-fr.pdf" },
    ])
})

test("the version labels are not the document's title", () => {
    expect(parseListing(decret)[0]!.title.includes("Version.")).toBe(false)
})

describe("when the page's shape is not what the portal serves today", () => {
    test("a page without sections fails loudly", () => {
        expect(() => parseListing("<p>nothing</p>")).toThrow("no sections (h2)")
    })

    test("a page whose sections list no document fails loudly", () => {
        expect(() => parseListing("<h2>S</h2><p>prose without a link</p>")).toThrow("no listed document")
    })

    test("a document linked outside download/pdf/ fails loudly", () => {
        expect(() => parseListing('<h2>S</h2><p>text <a href="https://example.org/elsewhere.pdf">Version.Fr</a></p>')).toThrow(
            "outside download/pdf/",
        )
    })

    test("an anchor that is not a document fails loudly", () => {
        expect(() => parseListing('<h2>S</h2><p>see <a href="https://example.org/the-decree">https://example.org/the-decree</a></p>')).toThrow(
            "not a document",
        )
    })

    test("a version label the portal does not use today fails loudly", () => {
        expect(() => parseListing('<h2>S</h2><p>text <a href="download/pdf/x-1-fr.pdf">Télécharger</a></p>')).toThrow("unknown version label")
    })
})
