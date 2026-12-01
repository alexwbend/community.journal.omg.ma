# Convert an extracted Bulletin Officiel text into Akoma Ntoso 3.0

Input: the body text of one published text (Arabic edition of Morocco's Bulletin Officiel), one
printed line per line, page breaks marked `[page N]`; and its index metadata row (type, number,
date, title, issue, page; the issue's date).

Output: the `<akomaNtoso>` document as the answer, one Akoma Ntoso 3.0 act (namespace
`http://docs.oasis-open.org/legaldocml/ns/akn/3.0`) that validates against the OASIS
akomantoso30.xsd.

## Rules

- **Verbatim.** Every word of the source text appears in the document, in order, as printed. Do not
  translate, summarise, correct or reword. Join lines broken by the layout into running text; drop
  the `[page N]` markers (record page breaks as `<eol/>`-free running text; page numbers go in the
  publication metadata only). The only text you add is in `<meta>` and in `<docTitle>`, taken from the
  index title.
- **Document type.** `act` for dahirs, lois, décrets, arrêtés, décisions (`name` attribute: dahir,
  loi, decret, arrete, arrete-conjoint, decision); `doc` only if nothing else fits.
- **FRBR URIs** (country `ma`, language `ara`):
  - Work: `/akn/ma/act/<name>/<date of the text, YYYY-MM-DD>/<number with dots replaced by ->`
  - Expression: `<work>/ara@<issue date>`
  - Manifestation: `<expression>.akn`; `FRBRthis` values add `/!main` (and `.xml` for the manifestation)
  - `FRBRdate` Generation = the text's date; publication = the issue date; transform = today.
  - Work and Expression: `FRBRauthor href="#<issuer>"`, with the issuer in `<references>` as a
    `TLCOrganization` or `TLCPerson` (eId, href `/ontology/organization/ma/<slug>`, showAs in Arabic).
  - Manifestation: `FRBRauthor href="#journal"` — the manifestation (this XML) is ours, not the
    issuer's — with `<TLCOrganization eId="journal" href="/ontology/organization/journal.omg.ma" showAs="journal.omg.ma"/>`
    in `<references>`.
- **Publication:** `<publication date="<issue date>" name="الجريدة الرسمية" showAs="الجريدة الرسمية" number="<issue>"/>`
  and the start page in a `<proprietary source="#journal">` block (`<journal:page>` is not allowed:
  use a plain `<proprietary>` with a child element in a namespace of your own, e.g.
  `xmlns:bo="https://journal.omg.ma/ns/bo"` and `<bo:page>1234</bo:page>`).
- **Structure:**
  - `<preface>`: `<longTitle><p>` with `<docType>`, `<docNumber>`, `<docDate date="...">` and
    `<docTitle>` (from the index title).
  - `<preamble>`: the issuing authority line and every «بناء على» / «وعلى» citation as a
    `<citation>` inside `<citations>`, the formula «قرر ما يلي» / «أصدرنا أمرنا الشريف بما يلي» as a
    `<formula name="enactingFormula">`.
  - `<body>`: one `<article eId="art_N">` per «المادة» / «الفصل», with `<num>` (as printed) and
    `<heading>` when the article has one, the text in `<content><p>` or numbered items as
    `<paragraph>`/`<list>`; higher divisions (الباب، القسم، الفرع، الجزء) as `<book>`, `<title>`,
    `<chapter>`, `<section>` with `<num>` and `<heading>`.
  - `<conclusions>`: the place and date of signature («وحرر ب...») and signatures («الإمضاء :», «وقعه
    بالعطف»), as `<p>` with `<signature>` / `<person>`.
  - An annex («ملحق») goes in `<attachments><attachment><doc name="annex">` with its own
    `<meta>` (identification of the annex) and `<mainBody>`.
  - A dahir promulgating a law: the dahir is the `act`; the promulgated law follows as an
    `<attachment>` holding an `act` of its own (name `loi`, its own FRBR URIs from its number).
- **References:** every cited text («القانون رقم 70.14», «المرسوم رقم 2.17.420») wrapped in
  `<ref href="/akn/ma/act/<name>/<number-with-dashes>">` (date unknown is fine: omit it).
- **eIds** follow the AKN naming convention (`art_1`, `art_1__para_1`, `chp_1`, `preamble`, ...),
  unique in the document.

## Check

The answer is judged by the pipeline right after it arrives: schema validation, then fidelity both
ways — the share of source words kept, in order, and the share of the document's words that come
from the source. To pass, the schema must validate and fidelity must be at least 98% both ways. A
conversion that fails is sent back, with the check's findings, to a stronger model; nothing you can
write here is checked by you, so make the one answer your best final document.
