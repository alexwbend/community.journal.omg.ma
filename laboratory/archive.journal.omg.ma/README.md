# archive.journal.omg.ma

A research attempt at a search engine over the national gazette: a
single-page application that scrolls through every issue of the Bulletin
Officiel, rendering the PDF beside a summary panel, with a subject filter as
the entry point to search.

- origin: `github.com/openmoroccangovernment/archive.journal.omg.ma`
- period: 2025-11-01, four `wip` commits in one day (`0c0dee8`, `b0980af`,
  `72dde0c`, `d80a998`)
- stack: Vite, React 19, TypeScript, Tailwind 4 with the typography plugin,
  Ant Design 5, `pdfjs-dist`, `react-window`
- hosting: Firebase Hosting, site `archive-journal` in project
  `openmoroccangovernment-a3407`, deployed by the GitHub Actions workflows
  under `.github/workflows/`

## what it does

Everything is in `src/main.tsx`:

- `Application` lays out a three-column page: a sidebar with the Arabic title
  (حكومة مغربية مفتوحة), the archive and gazette headings, a `Controls` form,
  and a footer; and a two-column virtualized `List` of 4870 rows, one per
  issue.
- `Issue` fetches `<n>.pdf` from `https://omg.trizze.xyz/` (the object store
  the artifacts service filled), renders every page to a canvas with pdf.js
  scaled to the column width, and shows a `Marker` panel next to it.
- `Marker` is a placeholder: issue number, summary, and highlights filled with
  lorem ipsum. It is where the parsed, structured content was meant to go.
- `Controls` is a `scope` select over 24 subject categories (laws, decrees,
  appointments, finance, and so on) and a `travel` button. Neither is wired.

## what was learned

- The interaction model: the archive is a continuous scroll through the
  gazette, and search is travelling to a position in it rather than a result
  list.
- Rendering whole issues with pdf.js in the browser is viable for preview but
  heavy; rows use `useDynamicRowHeight` to cope with varying page counts.
- The subject taxonomy in `Controls` is a first draft of how to classify
  gazette content.
- The row count (4870) and the `<n>.pdf` key scheme assume issues are
  numbered contiguously from 1, which matches the `BoNum` key the artifacts
  service used.

## notes for incorporation

- `omg.trizze.xyz` is a third-party host for the issue PDFs; the current
  `services/storage` should replace it.
- The `Marker` panel is the contract between the parser (see
  `old.journal.omg.ma`) and the archive UI.
