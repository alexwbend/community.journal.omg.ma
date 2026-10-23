# inspector.omg.ma

A mini tool for inspecting the contents of a PDF: drop a file, see a page
rendered, select a region, and read the content-stream operators that drew
it. It is the visual companion to the parser in `old.journal.omg.ma`, built
to see what the parser sees. Its package is named
`inspector._.journal.omg.ma`, placing it under the journal.

- origin: `github.com/openmoroccangovernment/inspector.omg.ma`, pushed as a
  single `wip` commit (`ef16791`) on 2026-10-23
- stack: Bun (`Bun.serve` with HTML routes and HMR on port 3434), React 19,
  Tailwind 4 through `bun-plugin-tailwind`, pdf.js loaded from a CDN as
  `window.pdfjsLib`
- `backup.html` is the first version, a single self-contained page with
  inline styles and script, before the split into `src/`

## what it does

- `hooks/usePDF.ts` loads the document, renders pages to canvases at the
  current zoom, and for each page runs `analyzeOperators` over the page's
  operator list.
- `utils/pdfOperators.ts` is a graphics-state simulator: it replays the
  operators (save/restore, `cm`, text matrix, font size, rectangles, text
  showing, XObjects) and computes a canvas-space bounding box for each one.
  `OPS_META` names every operator, assigns it a category, and formats it as
  the PDF syntax it came from.
- `hooks/useSelection.ts` captures a drag on the canvas as a bounding box.
  `OperatorList` then shows the operators whose boxes intersect it (filter
  mode `sel`) or the whole page.
- `BoundingBoxOverlay` and `CategoryLegend` draw every operator's box over
  the page, colored by category: graphics state, path, paint, clip, text,
  color, XObject, marked content. Categories can be toggled.
- `StatusBar` reports cursor position in page coordinates and the selection
  size; `ZoomControls` and `PageControls` do what their names say.

`IMPLEMENTATION_NOTES.md` explains the coordinate systems (PDF user space,
canvas space, the CTM and viewport transform) and the selection-to-operator
mapping.

## what was learned

- Reversing from a visual region to the operators behind it needs a
  graphics-state simulator over the operator list, not just pdf.js's text
  layer. The same simulation is what `markleft2` does server-side with qpdf;
  the two should agree.
- Text bounding boxes are approximated from font size and character count
  (`fontSize * 0.55 * chars`), which is enough for selection but not for
  measurement. Real glyph widths, as `markleft2` reads from the font's `/W`
  array, would make the boxes exact.

## notes for incorporation

- `old.journal.omg.ma`'s dashboard has an empty `features/inspector` stub:
  this tool was meant to become that feature.
- `src/index.ts` still carries the `bun init` hello-world API routes; drop
  them.
- No secrets, no large files.
