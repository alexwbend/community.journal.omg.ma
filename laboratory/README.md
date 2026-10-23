# laboratory

Research attempts that preceded this repository. Work on `journal.omg.ma` was
scattered across several small repositories; each is backed up here verbatim
(minus `.git`, `node_modules`, build output, and secrets) so it can be
incorporated into the application gradually. Each attempt has a `README.md`
describing what it did and what it taught, and keeps its own original README
as `README.original.md` where one existed.

| attempt | what it was | period |
|---------|-------------|--------|
| [artifacts.journal.omg.ma](artifacts.journal.omg.ma/) | a service that acquires national gazette issues from the SGG and stores them in object storage | 2025-01 to 2026-10 |
| [archive.journal.omg.ma](archive.journal.omg.ma/) | a search engine over the national gazette: continuous scroll of issue PDFs with a summary panel and subject filter | 2025-11 |
| [old.journal.omg.ma](old.journal.omg.ma/) | the first mini dashboard to preview national gazette contents and parse them: an API that ingests issues, extracts positioned text from their PDFs and fingerprints their layout, and a dashboard over it | 2025-12 to 2026-03 |
| [inspector.omg.ma](inspector.omg.ma/) | a mini tool for inspecting the contents of a PDF: renders a page and lists the content-stream operators behind any region you select | 2026 |

Together they cover the stages the project needs: acquisition (artifacts),
parsing and its tooling (old, inspector), and presentation and search
(archive).

Nothing in this directory is wired into the application. Each attempt is
tracked by a workload on the `journal.omg.ma` Notion project that says what
incorporating it means.
