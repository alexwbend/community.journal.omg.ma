// The quasi-normative procurement documents acquired from marchespublics.gov.ma (the Portail
// Marocain des Marchés Publics of the Trésorerie Générale du Royaume): the cahiers des charges
// and the rest of the instruments normative for every bidder — the class the Bulletin officiel
// stopped publishing in the law 53-13 era. Plain TypeScript with no Bun API: the api (Node)
// imports it too.

// The portal serves the class on one page (Veille juridique & réglementaire) the site's own menu
// links to; every section, every PDF the class has, is listed there. The query string is
// decorative — the server answers the page whatever it holds — the values are the menu's.
export const LISTING_URL = "https://www.marchespublics.gov.ma/pmmp/textereg.html?rubrique6&lang=fr"

// A document version's language, as the portal labels the link to it (Version.Ar, Version.Fr,
// Version.En). The `ar` and `fr` name versions of one document on their own; they are not the
// Bulletin officiel's editions, though the letters are the same.
export type Language = "ar" | "fr" | "en"

// R2 key of a document version's PDF: `marchespublics/<name>.pdf`. The prefix is this module's
// own key space; nothing of the editions' `ar/…` and `fr/…` layout (which other projects read
// the gazette through) is reused. Versions that share a file share the key.
export function key(name: string): string {
    return `marchespublics/${name}.pdf`
}
