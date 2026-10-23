# old.journal.omg.ma

The first mini dashboard to preview national gazette contents and parse them.
This is the largest of the research attempts and the one that produced the
parsing know-how: an API that ingests issues, extracts positioned text
fragments from their PDFs, and classifies issues by their typography; and a
dashboard to browse the results.

- origin: `github.com/openmoroccangovernment/old.journal.omg.ma`, pushed as a
  single `wip` commit (`41d95e4`) on 2026-10-23; the Prisma migrations date
  the work from 2025-12-14 to 2026-03-06
- two packages: `api/` (Node, tsx, Express 4, Prisma 7 on SQLite, AWS SDK S3
  client, with `qpdf` as an external CLI) and `application/` (Bun-served
  React 19, React Router 7, TanStack Query, Ant Design 6, d3, pdf.js,
  react-markdown)
- a nested `application/laboratory/` holds two earlier experiments, see below

## api

`index.ts` starts Express on `PORT`, mounts the resources, and starts the
ingestor on a daily interval.

- `ingestor/` is the acquisition step from `artifacts.journal.omg.ma`, grown
  up: it calls the same SGG listing endpoint, upserts an `Issue` row per entry
  (`BoId` as id, `BoNum` as unique number, `BoDate` parsed from the
  `/Date(ms)/` format, `BoUrl`), and uploads `<BoNum>.pdf` to the bucket when
  missing.
- `parser/markleft2.ts` is the parser (`markleft.ts` is its deprecated first
  version). Given a PDF URL it runs `qpdf` to dump objects and content
  streams, resolves CID fonts through their ToUnicode CMaps, replays the text
  operators to recover each text run's position, font, size, spacing, width
  and color, and returns `Fragment[]`. On top of fragments it offers
  `groupFragments` (by line, page, column, font or style),
  `groupParagraphs`, `detectTables` from drawn rects and lines, and three
  typographic measures:
  - `symbols`: the set of `baseFont|fontSize` signatures used in an issue
  - `fingerprint`: the sorted symbols joined, identifying the issue's layout
    template
  - `analyze()`: per symbol, the share of characters set in it
- `schema.prisma` models `Issue`, `Fragment` (one row per positioned text
  run), `Fingerprint`, `Symbol` (with an optional `semantic` role such as
  heading or paragraph), `IssueAnalysis`, and `Artifact`.
- `resources/` expose `/issue` (list, distribution over time, one by number,
  `POST /:number/parse`), `/fingerprint` (list, distribution, clusters, one,
  its issues and symbols), `/symbol` (patch the semantic role), `/artifact`,
  and `/stats`.
- `scripts/` run the measures over the whole corpus: `fingerprint.ts`,
  `symbols.ts`, `analysis.ts`; `debug_lines.ts` and `inspect_lines.ts` probe
  table rules on a sample issue.
- `markleft-debug.json` and `parser/test-download.pdf` are a parser dump and a
  sample issue kept for debugging.

## application

A dashboard over the API, named `hammurabi.napkin.solutions` in its
`package.json`. Routes: `/` lists sources (issues) with a distribution chart
and statistics; `/source/:number` shows one issue with details, entities and a
PDF viewer; `/artifact/:identifier` shows an artifact with overview and
lineage (mock data); `/fingerprints` and `/fingerprints/clusters` browse the
layout templates; `/fingerprint/:id` lists a template's issues and symbols.
`features/inspector/` is an empty stub.

## application/laboratory

- `artifact/`: the original extraction experiment, a Bun script
  (`markleft.ts`) plus a React annotator that overlays extracted fragments on
  the rendered PDF. Its `REPORT.md` is the write-up of everything learned
  about PDF content streams, CID fonts and ToUnicode CMaps, right-to-left
  reversal at segment level so ligatures survive, TJ arrays, position
  tracking, glyph widths, and `qpdf` usage. Read it before touching the
  parser. `source/` holds issues 7462 and 7463; `output.*` and
  `annotations.json` are its generated results.
- `application/`: a one-file prototype of the dashboard before it was split
  into features.

## what was learned

- Parsing the gazette is feasible deterministically from the content stream,
  without OCR, as long as fonts are resolved through their CMaps and RTL is
  reversed per CID segment.
- Issues fall into a small number of layout templates, visible as font
  fingerprints. Classifying symbols once per template (heading, paragraph,
  list item) is the route to structure, and the dashboard was built to do
  that classification by hand.
- Tables can be recovered from drawn rules.

## notes for incorporation

- `api/.env` was committed to the origin repository with the same S3
  credentials as `artifacts.journal.omg.ma`; it is not copied here, see
  `api/.env.example`. Rotate them.
- The parser depends on a `qpdf` binary on the host.
- The current `journal.omg.ma` application already carries the same shape
  (`features/`, `services/`, `resources/`, Prisma); this attempt is the
  reference for the `Issue` and `Fragment` models and for the parser.
