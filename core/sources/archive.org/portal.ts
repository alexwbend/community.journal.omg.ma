// archive.org (the Internet Archive): the one open host of the historical gazette evaluation, and
// the reachability record of every host it weighed. Plain TypeScript with no Bun API.
//
// What "historical gazettes" means here: the gazette series this corpus acquires is the Bulletin
// officiel, whose oldest entry is 1912 (sgg.gov.ma's listing, below) and which sgg.gov.ma already
// publishes in full; "historical" is therefore that older BO archive, plus the colonial-era
// gazettes outside the BO series (the Spanish protectorate's Boletín Oficial, the Tangier zone's
// bulletin, anything that predates the BO itself).
//
// Reachability record (probes of the 2026-12-10 coverage run, GET only, browser user agent):
//
//   * sgg.gov.ma (the BO's own publisher) answers. Its two general AjaxMethod listings came back
//     complete: fr 4901 entries, 1912-11-01 (no 1) → 2026-11-19 (no 7562); ar 7843 entries,
//     1913-02-01 → 2026-12-08. 2382 French and 2308 Arabic entries are dated 1956 or earlier, and
//     the old files (e.g. /BO/bo_fr/1912/bo_1_fr.pdf) answer 206 application/pdf. That listing is
//     already what sources/sgg.gov.ma reads, so the older BO archive needs no new workflow: it is
//     acquired by the sgg.gov.ma DAG (Issue rows, <edition>/<number>.pdf in R2).
//   * gallica.bnf.fr is behind Cloudflare from this vantage: 403 on robots.txt, the home page and
//     the SRU API alike.
//   * archive.org answers (robots.txt allows everything but /control/ and /report/), and its
//     advancedsearch and metadata APIs return JSON. No historical Moroccan gazette is there: the
//     query below returns 0, and title searches for the BO / JO / Boletín Oficial under
//     Maroc/Marruecos/Morocco return only modern reprints.
//   * www.loc.gov answers on / and robots.txt, but its search and
//     /collections/foreign-legal-gazettes/ answer 403 Cloudflare ("Just a moment…"), and
//     tile.loc.gov 403s too.
//   * babel.hathitrust.org, catalog.hathitrust.org and www.hathitrust.org all answer 403
//     Cloudflare.
//   * bnrm.ma answers (Joomla), but its online catalogue (encore.bnrm.ma) redirect-loops through a
//     CAS login and its digital collection (muc.deepwebaccess.com) answers 409 with a bot
//     detector; archives.gov.ma does not resolve at all from this vantage.
//
// Decision: no usable listing of historical gazettes exists from this vantage except sgg.gov.ma's
// own (already acquired). This module is therefore a deferring pass on archive.org, the only host
// with an open, parseable listing API: it searches for historical gazette items and, while none is
// listed, logs the deferral and exits 0. If such an item ever appears it is reconciled into
// RegulatorDocument under portal "archive.org" (not Issue: these are scanned volumes identified by
// item/file, not sgg's numbered issues, and a second scan of an issue must never flag sgg's stored
// row as changed), then archived under regulators/archive.org/ and read for text.
import { key } from "../shared/regulators"

export const PORTAL = "archive.org"

// The Internet Archive, reachable as is.
export const SITE = "https://archive.org"

// Its Solr search endpoint (JSON), the listing this pass walks.
export const SEARCH = `${SITE}/advancedsearch.php`

// The historical gazette search: a gazette title (the BO's, the JO's, a gazette, the Spanish
// Boletín Oficial) under Morocco's name in the languages its gazettes were printed in, dated
// 1800–1956. 1956 is independence: later bulletins are the modern BO, which sgg.gov.ma lists
// already; 1800 bounds the pre-1912 material. An item without a `year` is left out: it cannot be
// told from a modern reprint, and guessing would acquire the wrong documents.
export const QUERY =
    '(title:("bulletin officiel") OR title:("journal officiel") OR title:(gazette) OR title:("boletin oficial"))' +
    " AND (title:(maroc) OR title:(marruecos) OR title:(morocco) OR title:(المغرب))" +
    " AND year:[1800 TO 1956]"

// Results per search page.
export const ROWS = 100

// R2 key of a document's file: `regulators/archive.org/<slug>-<hash12>.pdf` (shared/regulators).
export function fileKey(document: { id: string }): string {
    return key(PORTAL, document.id)
}
