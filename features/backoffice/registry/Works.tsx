// The registry's works view: the same corpus, grouped by identity instead of by source row.
// One row per Work (/works), its Expressions across sources and the Manifestations the lake
// stored under them (/works/:iri). The documents view keeps the provenance; this one keeps the
// FRBR spine the provenance points into.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Descriptions, Drawer, Select, Skeleton, Table, Tag } from "antd";
import type { SorterResult } from "antd/es/table/interface";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { TYPES, get } from "./data";

const MONO = { fontFamily: "monospace", direction: "ltr", unicodeBidi: "isolate" } as const;

interface Work {
    id: string;
    attributes: {
        iri: string;
        documentType: string | null;
        name: string | null;
        labels: { ar: string; fr: string; en: string } | null;
        actor: string | null;
        actorLabels: { ar: string; fr: string; en: string } | null;
        date: string | null;
        number: string | null;
        expressions: number;
        // Only the work page carries the stored artifacts' count.
        manifestations?: number;
        sources: string[];
    };
}

interface Expression {
    type: "expressions";
    id: string;
    attributes: {
        role: "original" | "repost" | "attachment";
        expression: string | null;
        evidence: string | null;
        kind: string;
        key: string;
        source: string;
        documentType: string | null;
        name: string | null;
        status: string;
        language: string | null;
        version: string | null;
        date: string | null;
        number: string | null;
        title: string | null;
        url: string | null;
        file: string | null;
    };
    links: { self: string };
    relationships?: { manifestations?: { data: { type: string; id: string }[] } };
}

interface Manifestation {
    type: "manifestations";
    id: string;
    attributes: {
        expression: string;
        format: string;
        key: string | null;
        hash: string | null;
        valid: boolean | null;
        schemaError: string | null;
        fidelity: number | null;
        precision: number | null;
        source: string | null;
        registryExpression: string | null;
        updatedAt: string;
    };
}

interface Relation {
    type: "workRelations";
    id: string;
    attributes: {
        subject: string;
        relation: string;
        target: string;
        outcome: string;
        object: string | null;
        candidates: string[];
        evidence: string | null;
    };
}

interface Detail {
    data: Work & {
        relationships: { expressions: { data: { type: string; id: string }[] } };
    };
    included: (Expression | Manifestation | Relation)[];
    meta: { ambiguous: { kind: string; key: string; reason: string; candidates: string[]; registry: string }[] };
}

// A Work IRI as the api's path for it: /works/akn/ma/act/…, each segment encoded.
const workPath = (iri: string) => `/works${iri.split("/").map(encodeURIComponent).join("/")}`;

function useLabel() {
    const { i18n } = useTranslation();
    const language = (i18n.resolvedLanguage ?? i18n.language).slice(0, 2) as "ar" | "fr" | "en";
    return (row: { attributes: { labels: Work["attributes"]["labels"]; name: string | null } }) =>
        row.attributes.labels?.[language] ?? row.attributes.name ?? "";
}

export default function Works() {
    const { t } = useTranslation();
    const format = useFormat();
    const label = useLabel();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("wpage")) || 1;
    const size = Number(parameters.get("wsize")) || 20;
    const type = parameters.get("wtype") ?? "";
    const sort = parameters.get("wsort") ?? "iri";
    const [open, setOpen] = useState<Work | null>(null);

    function update(next: Record<string, string | number | undefined>) {
        const merged: Record<string, string | number | undefined> = { wtype: type, wsort: sort, wsize: size, wpage: page, ...next };
        const result = new URLSearchParams(parameters);
        for (const [name, value] of Object.entries(merged)) {
            const text = value === undefined ? "" : String(value);
            if (!text || (name === "wpage" && text === "1") || (name === "wsize" && text === "20") || (name === "wsort" && text === "iri")) result.delete(name);
            else result.set(name, text);
        }
        setParameters(result);
    }

    const query = useQuery({
        queryKey: ["works", type, sort, page, size],
        queryFn: () =>
            get<{ data: Work[]; meta: { total: number } }>(
                "/works",
                new URLSearchParams({
                    ...(type ? { "filter[type]": type } : {}),
                    sort,
                    "page[number]": String(page),
                    "page[size]": String(size),
                }),
            ),
        placeholderData: keepPreviousData,
    });

    const detail = useQuery({
        queryKey: ["works", "one", open?.id],
        enabled: open !== null,
        queryFn: () => get<Detail>(workPath(open!.id)),
    });

    const sorted = sort.replace(/^-/, "");
    const order = (field: string) => (sorted === field ? (sort.startsWith("-") ? ("descend" as const) : ("ascend" as const)) : null);
    function onSort(sorter: SorterResult<Work> | SorterResult<Work>[]) {
        const single = Array.isArray(sorter) ? sorter[0] : sorter;
        const field = single?.columnKey as string | undefined;
        update({ wsort: !single?.order || !field ? "iri" : single.order === "descend" ? `-${field}` : field, wpage: 1 });
    }

    const included = detail.data?.included ?? [];
    const expressions = included.filter((row): row is Expression => row.type === "expressions");
    const manifestations = included.filter((row): row is Manifestation => row.type === "manifestations");
    const relations = included.filter((row): row is Relation => row.type === "workRelations");
    // The source rows grouped under the expression they minted (or their own row while unminted).
    const groups = new Map<string, Expression[]>();
    for (const row of expressions) {
        const iri = row.attributes.expression ?? `${t("backoffice.registry.works.drawer.unminted")} · ${row.id}`;
        groups.set(iri, [...(groups.get(iri) ?? []), row]);
    }
    const under = (iri: string) => manifestations.filter((row) => row.attributes.expression === iri);
    const verdict = (valid: boolean | null) =>
        valid === null ? (
            <Tag>{t("backoffice.registry.works.drawer.unjudged")}</Tag>
        ) : (
            <Tag color={valid ? "green" : "red"}>{t(valid ? "backoffice.registry.works.drawer.valid" : "backoffice.registry.works.drawer.invalid")}</Tag>
        );

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Select<string>
                    className="w-56"
                    allowClear
                    placeholder={t("backoffice.registry.columns.type")}
                    value={type || undefined}
                    options={TYPES.map((value) => ({ value, label: t(`backoffice.registry.types.${value}`) }))}
                    onChange={(value) => update({ wtype: value, wpage: 1 })}
                />
            </div>
            <Table<Work>
                rowKey="id"
                size="small"
                scroll={{ x: "max-content" }}
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: <Alert type="error" showIcon message={(query.error as Error).message} /> } : undefined}
                onRow={(row) => ({ onClick: () => setOpen(row), className: "cursor-pointer" })}
                onChange={(_, __, sorter) => onSort(sorter)}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: query.data?.meta.total,
                    showSizeChanger: true,
                    pageSizeOptions: [20, 50, 100],
                    showTotal: (total) => t("backoffice.registry.works.total", { total: format.number(total) }),
                    onChange: (nextPage, nextSize) => update({ wpage: nextSize !== size ? 1 : nextPage, wsize: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.registry.works.columns.work"),
                        key: "iri",
                        sorter: true,
                        sortOrder: order("iri"),
                        render: (_, row) => (
                            <span className="flex flex-col">
                                <span>{label(row)}</span>
                                <span className="text-xs text-[var(--muted)] break-all" style={MONO}>
                                    {row.attributes.iri}
                                </span>
                            </span>
                        ),
                    },
                    {
                        title: t("backoffice.registry.columns.type"),
                        render: (_, row) =>
                            row.attributes.documentType ? <Tag>{t(`backoffice.registry.types.${row.attributes.documentType}`, row.attributes.documentType)}</Tag> : "—",
                    },
                    {
                        title: t("backoffice.registry.works.columns.expressions"),
                        key: "expressions",
                        align: "end",
                        sorter: true,
                        sortOrder: order("expressions"),
                        render: (_, row) => <span className="tabular-nums">{format.number(row.attributes.expressions)}</span>,
                    },
                    {
                        title: t("backoffice.registry.works.columns.sources"),
                        render: (_, row) => (
                            <span className="flex flex-wrap gap-1">
                                {row.attributes.sources.map((source) => (
                                    <Tag key={source} className="!me-0">
                                        {source}
                                    </Tag>
                                ))}
                            </span>
                        ),
                    },
                ]}
            />
            <Drawer
                open={open !== null}
                onClose={() => setOpen(null)}
                size={720}
                title={
                    open && (
                        <span className="flex flex-col">
                            <span>{label(open)}</span>
                            <span className="text-xs font-normal text-[var(--muted)] break-all" style={MONO}>
                                {open.attributes.iri}
                            </span>
                        </span>
                    )
                }
            >
                {detail.isError && <Alert type="error" showIcon message={(detail.error as Error).message} />}
                {detail.isLoading && <Skeleton active paragraph={{ rows: 6 }} />}
                {detail.data && (
                    <div className="flex flex-col gap-5">
                        <Descriptions
                            size="small"
                            bordered
                            column={1}
                            items={[
                                { key: "type", label: t("backoffice.registry.columns.type"), children: detail.data.data.attributes.documentType ?? "—" },
                                { key: "date", label: t("backoffice.registry.columns.date"), children: detail.data.data.attributes.date ?? "—" },
                                { key: "number", label: t("backoffice.registry.columns.number"), children: <span style={MONO}>{detail.data.data.attributes.number ?? "—"}</span> },
                                {
                                    key: "expressions",
                                    label: t("backoffice.registry.works.columns.expressions"),
                                    children: format.number(detail.data.data.attributes.expressions),
                                },
                                {
                                    key: "manifestations",
                                    label: t("backoffice.registry.works.drawer.manifestations"),
                                    children: format.number(detail.data.data.attributes.manifestations ?? manifestations.length),
                                },
                                { key: "sources", label: t("backoffice.registry.works.columns.sources"), children: detail.data.data.attributes.sources.join(", ") },
                            ]}
                        />
                        <section className="flex flex-col gap-3">
                            <h3 className="m-0 text-sm font-semibold">{t("backoffice.registry.works.drawer.expressions")}</h3>
                            {[...groups.entries()].map(([iri, rows]) => (
                                <div key={iri} className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--line)] p-3">
                                    <div className="text-xs break-all" style={MONO}>
                                        {iri}
                                    </div>
                                    {rows.map((row) => (
                                        <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
                                            <Tag className="!me-0">{t(`backoffice.registry.works.roles.${row.attributes.role}`)}</Tag>
                                            <span>{row.attributes.source}</span>
                                            <span className="text-[var(--muted)]">
                                                {row.attributes.kind}/{row.attributes.key}
                                            </span>
                                            {row.attributes.language && <Tag className="!me-0">{row.attributes.language}</Tag>}
                                            {row.attributes.version && <span className="text-[var(--muted)]">{row.attributes.version}</span>}
                                            {row.attributes.title && <span className="line-clamp-1 max-w-96">{row.attributes.title}</span>}
                                        </div>
                                    ))}
                                    {under(iri).length === 0 ? (
                                        <span className="text-sm text-[var(--muted)]">{t("backoffice.registry.works.drawer.noManifestations")}</span>
                                    ) : (
                                        under(iri).map((row) => (
                                            <div key={row.id} className="flex flex-col gap-1 border-t border-[var(--line)] pt-2 text-sm">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Tag color="blue" className="!me-0">
                                                        {row.attributes.format}
                                                    </Tag>
                                                    {verdict(row.attributes.valid)}
                                                    {row.attributes.source && <span className="text-[var(--muted)]">{row.attributes.source}</span>}
                                                    {row.attributes.fidelity !== null && (
                                                        <span className="text-[var(--muted)]">
                                                            {t("backoffice.registry.works.drawer.fidelity")} {format.number(row.attributes.fidelity)}%
                                                        </span>
                                                    )}
                                                    {row.attributes.precision !== null && (
                                                        <span className="text-[var(--muted)]">
                                                            {t("backoffice.registry.works.drawer.precision")} {format.number(row.attributes.precision)}%
                                                        </span>
                                                    )}
                                                </div>
                                                {row.attributes.key && (
                                                    <span className="text-xs break-all" style={MONO}>
                                                        {row.attributes.key}
                                                    </span>
                                                )}
                                                {row.attributes.schemaError && <span className="text-xs text-[var(--fail)]">{row.attributes.schemaError}</span>}
                                            </div>
                                        ))
                                    )}
                                </div>
                            ))}
                        </section>
                        {relations.length > 0 && (
                            <section className="flex flex-col gap-2">
                                <h3 className="m-0 text-sm font-semibold">{t("backoffice.registry.works.drawer.relations")}</h3>
                                {relations.map((row) => (
                                    <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
                                        <Tag className="!me-0">{row.attributes.relation}</Tag>
                                        <span className="text-xs break-all" style={MONO}>
                                            {row.attributes.object ?? row.attributes.target}
                                        </span>
                                        <span className="text-[var(--muted)]">{row.attributes.outcome}</span>
                                    </div>
                                ))}
                            </section>
                        )}
                        {detail.data.meta.ambiguous.length > 0 && (
                            <section className="flex flex-col gap-2">
                                <h3 className="m-0 text-sm font-semibold">{t("backoffice.registry.works.drawer.ambiguous")}</h3>
                                {detail.data.meta.ambiguous.map((row) => (
                                    <div key={`${row.kind}/${row.key}`} className="text-sm">
                                        <span style={MONO}>
                                            {row.kind}/{row.key}
                                        </span>{" "}
                                        <span className="text-[var(--muted)]">{row.reason}</span>
                                    </div>
                                ))}
                            </section>
                        )}
                    </div>
                )}
            </Drawer>
        </div>
    );
}
