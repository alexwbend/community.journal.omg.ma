// The tables a corpus dataset carries: the corpus' own models, never the application's (the
// backoffice's research projects, the chats, the model calls) and never the raw page images or
// lines (Page, BillPage) whose bulk belongs to the object storage, not to a research snapshot.
//
// `key` is the model's primary key, in the schema's order: the export pages through the table by
// it (a stable cursor while the pipeline writes), and a reader identifies a row by it.
// `timestamp` is the field a changelog between two versions can follow: `updatedAt` when the model
// has one (a row changed), `createdAt` when it is append-only (a row added), null when the table
// carries no time at all (snapshot-only: no delta can be derived).
export type Table = {
    name: string;
    model: string;
    key: readonly string[];
    timestamp: "updatedAt" | "createdAt" | null;
    // Exported only when asked for (--tables), because of its size or its being provenance.
    optional?: boolean;
};

export const TABLES: readonly Table[] = [
    { name: "issues", model: "issue", key: ["language", "number"], timestamp: "updatedAt" },
    { name: "entries", model: "entry", key: ["language", "number", "position"], timestamp: "updatedAt" },
    { name: "entry-categories", model: "entryCategory", key: ["key"], timestamp: "createdAt" },
    { name: "texts", model: "text", key: ["language", "number", "position"], timestamp: "updatedAt" },
    { name: "refs", model: "ref", key: ["id"], timestamp: "createdAt" },
    { name: "flags", model: "flag", key: ["id"], timestamp: "updatedAt" },
    { name: "flag-decisions", model: "flagDecision", key: ["id"], timestamp: "createdAt" },
    { name: "works", model: "work", key: ["source", "number"], timestamp: "updatedAt" },
    { name: "versions", model: "version", key: ["source", "number", "position"], timestamp: "updatedAt" },
    { name: "work-resolutions", model: "workResolution", key: ["kind", "key"], timestamp: "updatedAt" },
    { name: "work-relations", model: "workRelation", key: ["subject", "relation", "target"], timestamp: "updatedAt" },
    { name: "akn-works", model: "aknWork", key: ["iri"], timestamp: "updatedAt" },
    { name: "akn-expressions", model: "aknExpression", key: ["iri"], timestamp: "updatedAt" },
    { name: "akn-manifestations", model: "aknManifestation", key: ["expression", "format"], timestamp: "updatedAt" },
    { name: "bills", model: "bill", key: ["kind", "path"], timestamp: "updatedAt" },
    { name: "decisions", model: "decision", key: ["sourceId"], timestamp: "updatedAt" },
    { name: "decision-acts", model: "decisionAct", key: ["id"], timestamp: "createdAt" },
    { name: "documents", model: "document", key: ["identifier"], timestamp: null },
    { name: "historical", model: "historical", key: ["identifier"], timestamp: null },
    { name: "rule-documents", model: "ruleDocument", key: ["language", "number", "position"], timestamp: "updatedAt" },
    { name: "procurement-documents", model: "procurementDocument", key: ["name", "language"], timestamp: "updatedAt" },
    { name: "regulator-documents", model: "regulatorDocument", key: ["portal", "id"], timestamp: "updatedAt" },
    { name: "adala-texts", model: "adalaText", key: ["path"], timestamp: "updatedAt" },
    { name: "adala-releases", model: "adalaRelease", key: ["id"], timestamp: "updatedAt" },
    { name: "cross-checks", model: "crossCheck", key: ["language", "number", "position"], timestamp: "updatedAt" },
    // The registry's own table (resources/registry.ts reads it): a downstream study of bills,
    // decisions or regulators needs it to rebuild the registry resources it reads.
    { name: "source-documents", model: "sourceDocument", key: ["kind", "key"], timestamp: "updatedAt" },
];

export const DEFAULT_TABLES: readonly Table[] = TABLES.filter((table) => !table.optional);

export function tableByName(name: string): Table | undefined {
    return TABLES.find((table) => table.name === name);
}
