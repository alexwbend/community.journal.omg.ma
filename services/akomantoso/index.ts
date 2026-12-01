// Turns a raw gazette issue (its PDF) into its Akoma Ntoso equivalent, through deterministic stages:
//
//   0. extract    PDF → positioned text fragments (markleft.ts, qpdf)
//   1. layout     fragments → pages of lines in reading order, running headers set apart (layout.ts)
//   2. structure  lines → the issue's index and the texts it publishes, split into paragraphs (structure.ts)
//   3. serialize  structure → Akoma Ntoso 3.0 officialGazette XML (serialize.ts)
//
// Later stages refine (2): article hierarchy (المادة), considérants (بناء على), signatures, the texts' own
// dates, and glyphs the decorative heading font does not map back to text.
import { writeFile } from "node:fs/promises";
import Markleft from "./markleft";
import layout from "./layout";
import structure from "./structure";
import serialize, { MEDIA_TYPE } from "./serialize";

export { MEDIA_TYPE };

export interface Report {
    pages: number;
    index: { pages: number[]; entries: number };
    texts: { total: number; located: { number: number; page: number; order: number }; paragraphs: number };
    warnings: string[];
    durations: Record<"extract" | "layout" | "structure" | "serialize", number>; // milliseconds
}

export async function transform(issue: { number: string; date: Date; pdf: string }): Promise<{ xml: string; report: Report }> {
    const durations = {} as Report["durations"];
    const time = async <T>(stage: keyof Report["durations"], run: () => T | Promise<T>): Promise<T> => {
        const start = performance.now();
        const result = await run();
        durations[stage] = Math.round(performance.now() - start);
        return result;
    };

    const fragments = await time("extract", () => new Markleft(issue.pdf).parse());
    if (!fragments.some((fragment) => fragment.text.trim() !== "")) {
        throw new Error(`BO ${issue.number} has no text layer: it is a scanned issue and needs OCR`);
    }
    const pages = await time("layout", () => layout(fragments, issue));
    const result = await time("structure", () => structure(pages));
    const xml = await time("serialize", () => serialize({ number: issue.number, date: issue.date, source: issue.pdf }, result));

    return {
        xml,
        report: {
            pages: pages.length,
            index: { pages: result.pages.index, entries: result.index.length },
            texts: {
                total: result.texts.length,
                located: {
                    number: result.texts.filter((text) => text.located === "number").length,
                    page: result.texts.filter((text) => text.located === "page").length,
                    order: result.texts.filter((text) => text.located === "order").length,
                },
                paragraphs: result.texts.reduce((sum, text) => sum + text.paragraphs.length, 0),
            },
            warnings: result.warnings,
            durations,
        },
    };
}

// Run directly on an issue in the database, reading its archived PDF:
// `node --env-file=secrets/api.development.env --import tsx services/akomantoso/index.ts <number> [output.xml]`
if (import.meta.main) {
    const { default: database } = await import("../database");
    const { url } = await import("../storage");
    const { key } = await import("../../core/sources/sgg.gov.ma/editions");

    const number = process.argv[2];
    const issue = number ? await database.issue.findUnique({ where: { language_number: { language: "ar", number } } }) : null;
    if (!issue) {
        console.error(number ? `Issue ${number} not found` : "Usage: index.ts <number> [output.xml]");
        process.exit(1);
    }
    const { xml, report } = await transform({ number: issue.number, date: issue.date, pdf: url(key("ar", issue.number)) });
    const output = process.argv[3] ?? `${issue.number}.akn.xml`;
    await writeFile(output, xml);
    console.log(JSON.stringify(report, null, 2));
    console.log(`Written to ${output}`);
}
