// The registry: every document the corpus acquired, whatever its source, typed the way Akoma Ntoso
// types a document. Facets beside the rows (counts from /registry/counts), the rows themselves
// (/registry), a drawer for one row's every attribute. The filters live in the URL, so the home's
// overview and any link can open the section pre-filtered.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Checkbox, Descriptions, Drawer, Input, Segmented, Table, Tag } from "antd";
import type { SorterResult } from "antd/es/table/interface";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { PENDING, STATUSES, STATUS_COLORS, TYPES, UNKNOWN, get, iri, useCounts, type Count, type Entry } from "./data";
import Works from "./Works";
import PageHeader from "../../../components/PageHeader";

const SORTS = ["kind", "key", "date", "version", "updated"] as const;
const DEFAULT_SORT = "kind,key";
const DIMENSIONS = ["type", "source", "status", "language"] as const;
type Dimension = (typeof DIMENSIONS)[number];

const MONO = { fontFamily: "monospace", direction: "ltr", unicodeBidi: "isolate" } as const;

const split = (value: string | null) => (value ? value.split(",").filter(Boolean) : []);

function Iri({ entry }: { entry: Entry }) {
    const value = iri(entry);
    return value ? (
        <span className="iri" style={MONO}>
            {value}
        </span>
    ) : (
        <span>—</span>
    );
}

function StatusTag({ entry }: { entry: Entry }) {
    const { t } = useTranslation();
    const { status, pending } = entry.attributes;
    const reasons = status === "identity-pending" && pending.length ? ` · ${pending.map((reason) => t(`backoffice.registry.pending.${reason}`)).join(", ")}` : "";
    return (
        <Tag color={STATUS_COLORS[status]} className="!me-0">
            {t(`backoffice.registry.status.${status}`, status)}
            {reasons}
        </Tag>
    );
}

// The label of the declared local name, in the UI language.
function useNameLabel() {
    const { i18n } = useTranslation();
    return (entry: Entry) => {
        const { labels, name } = entry.attributes;
        const language = (i18n.resolvedLanguage ?? i18n.language).slice(0, 2) as "ar" | "fr" | "en";
        return labels?.[language] ?? name;
    };
}

// The pages of an `entry` row (key language/number/position): its text, its issue, and the two
// acquisition surfaces the registry demoted from the menu — the act's review list and the
// issue's entries, both addressed to this row.
function entryLinks(entry: Entry) {
    if (entry.attributes.kind !== "entry") return null;
    const [language, number, position] = entry.attributes.key.split("/");
    if (!language || !number || !position) return null;
    const query = (parameters: Record<string, string>) => new URLSearchParams(parameters).toString();
    return {
        text: `/backoffice/texts/${language}/${encodeURIComponent(number)}/${encodeURIComponent(position)}`,
        issue: `/backoffice/gazette/${language}/${encodeURIComponent(number)}`,
        act: `/backoffice/akns?${query({ language, issue: number, position })}`,
        entries: `/backoffice/entries?${query({ language, issue: number })}`,
    };
}

function Facet({ title, options, selected, onChange, single }: {
    title: string;
    options: { value: string; label: string; count?: number }[];
    selected: string[];
    onChange: (values: string[]) => void;
    single?: boolean;
}) {
    const { t } = useTranslation();
    const format = useFormat();
    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
                <strong className="text-sm">{title}</strong>
                {selected.length > 0 && (
                    <a className="text-xs" onClick={() => onChange([])}>
                        {t("backoffice.registry.clear")}
                    </a>
                )}
            </div>
            {options.map((option) => (
                <Checkbox
                    key={option.value}
                    className="!ms-0"
                    checked={selected.includes(option.value)}
                    disabled={!selected.includes(option.value) && option.count === 0}
                    onChange={(event) => {
                        const rest = single ? [] : selected.filter((value) => value !== option.value);
                        onChange(event.target.checked ? [...rest, option.value] : rest);
                    }}
                >
                    <span className="inline-flex justify-between gap-2 min-w-40">
                        <span>{option.label}</span>
                        {option.count !== undefined && <span className="text-[var(--muted)] tabular-nums">{format.number(option.count)}</span>}
                    </span>
                </Checkbox>
            ))}
        </div>
    );
}

export default function Registry() {
    const { t } = useTranslation();
    const format = useFormat();
    const nameLabel = useNameLabel();
    const [parameters, setParameters] = useSearchParams();
    // Two views of one corpus: the documents the registry acquired, and the works they identify.
    const view = parameters.get("view") === "works" ? "works" : "documents";
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 50;
    const sort = parameters.get("sort") ?? DEFAULT_SORT;
    const title = parameters.get("title") ?? "";
    const pending = parameters.get("pending") ?? "";
    const selection: Record<Dimension, string[]> = {
        type: split(parameters.get("type")),
        source: split(parameters.get("source")),
        status: split(parameters.get("status")),
        language: split(parameters.get("language")),
    };
    const [draft, setDraft] = useState(title);
    const [open, setOpen] = useState<Entry | null>(null);

    function update(next: Record<string, string | string[] | number | undefined>) {
        const merged: Record<string, string | string[] | number | undefined> = { ...selection, pending, title, sort, size, page, ...next };
        const result = new URLSearchParams();
        for (const [name, value] of Object.entries(merged)) {
            const text = Array.isArray(value) ? value.join(",") : value === undefined ? "" : String(value);
            if (!text) continue;
            if (name === "page" && text === "1") continue;
            if (name === "size" && text === "50") continue;
            if (name === "sort" && text === DEFAULT_SORT) continue;
            result.set(name, text);
        }
        setParameters(result);
    }
    const select = (dimension: Dimension | "pending") => (values: string[]) => update({ [dimension]: dimension === "pending" ? values[0] : values, page: 1 });

    // The filters the API takes. A type `unknown` is the rows without one: no filter selects them
    // except their status, so it asks for type-unknown.
    const filters: Record<string, string> = {};
    for (const dimension of DIMENSIONS) {
        const values = selection[dimension].filter((value) => dimension !== "type" || value !== UNKNOWN);
        if (values.length) filters[`filter[${dimension}]`] = values.join(",");
    }
    // Only the rows without a type selected: the registry has no filter for them but their status.
    if (selection.type.length === 1 && selection.type[0] === UNKNOWN && !selection.status.length) filters["filter[status]"] = "type-unknown";
    if (pending) filters["filter[pending]"] = pending;
    if (title) filters["filter[title]"] = title;

    const query = useQuery({
        queryKey: ["registry", "rows", filters, sort, page, size],
        queryFn: () =>
            get<{ data: Entry[]; meta: { total: number } }>(
                "/registry",
                new URLSearchParams({ ...filters, sort, "page[number]": String(page), "page[size]": String(size) }),
            ),
        placeholderData: keepPreviousData,
    });

    const counts = useCounts();
    const dimensionOf = (row: Count, dimension: Dimension) =>
        dimension === "type" ? (row.documentType ?? UNKNOWN) : dimension === "source" ? row.source : dimension === "status" ? row.status : (row.language ?? "—");
    // A facet counts the documents matching every other facet: a value shows what picking it would leave.
    function options(dimension: Dimension) {
        const totals = new Map<string, number>();
        for (const row of counts.data?.rows ?? []) {
            if (!DIMENSIONS.every((other) => other === dimension || !selection[other].length || selection[other].includes(dimensionOf(row, other)))) continue;
            const value = dimensionOf(row, dimension);
            totals.set(value, (totals.get(value) ?? 0) + row.count);
        }
        for (const value of selection[dimension]) if (!totals.has(value)) totals.set(value, 0);
        const order: readonly string[] = dimension === "type" ? [...TYPES, UNKNOWN] : dimension === "status" ? STATUSES : [];
        return [...totals.keys()]
            .sort((a, b) => (order.length ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b)))
            .map((value) => ({
                value,
                count: totals.get(value) ?? 0,
                label:
                    dimension === "type"
                        ? t(`backoffice.registry.types.${value}`, value)
                        : dimension === "status"
                          ? t(`backoffice.registry.status.${value}`, value)
                          : dimension === "language"
                            ? t(`common.editions.${value}`, value)
                            : value,
            }));
    }

    // Pending reasons are not in the counts: ask the registry for each, one row of it, and read the total.
    const reasons = useQuery({
        queryKey: ["registry", "pending", filters],
        queryFn: async () => {
            const base = { ...filters };
            delete base["filter[pending]"];
            const totals = await Promise.all(
                PENDING.map((reason) => get<{ meta: { total: number } }>("/registry", new URLSearchParams({ ...base, "filter[pending]": reason, "page[size]": "1" })).then((body) => body.meta.total)),
            );
            return Object.fromEntries(PENDING.map((reason, index) => [reason, totals[index]]));
        },
        placeholderData: keepPreviousData,
    });

    const sorted = (sort.split(",")[0] ?? "").replace(/^-/, "");
    const order = (field: (typeof SORTS)[number]) => (sorted === field ? (sort.startsWith("-") ? ("descend" as const) : ("ascend" as const)) : null);
    function onSort(sorter: SorterResult<Entry> | SorterResult<Entry>[]) {
        const single = Array.isArray(sorter) ? sorter[0] : sorter;
        const field = single?.columnKey as string | undefined;
        update({ sort: !single?.order || !field ? DEFAULT_SORT : single.order === "descend" ? `-${field}` : field, page: 1 });
    }

    const drawerLinks = open ? entryLinks(open) : null;
    const dash = (value: string | null | undefined) => value ?? "—";

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title={t("backoffice.registry.heading")}
                meta={
                    <Segmented
                        value={view}
                        options={[
                            { label: t("backoffice.registry.views.documents"), value: "documents" },
                            { label: t("backoffice.registry.views.works"), value: "works" },
                        ]}
                        onChange={(value) => update({ view: value === "works" ? "works" : undefined, page: 1 })}
                    />
                }
                actions={
                    view === "documents" ? (
                        <Input.Search
                            className="w-60"
                            placeholder={t("backoffice.registry.searchTitle")}
                            allowClear
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onSearch={(value) => update({ title: value.trim(), page: 1 })}
                        />
                    ) : undefined
                }
            />
            {view === "works" ? (
                <Works />
            ) : (
            <div className="flex gap-4 items-start">
                <aside className="w-56 shrink-0 flex flex-col gap-4">
                    {DIMENSIONS.map((dimension) => (
                        <Facet key={dimension} title={t(`backoffice.registry.facets.${dimension}`)} options={options(dimension)} selected={selection[dimension]} onChange={select(dimension)} />
                    ))}
                    <Facet
                        single
                        title={t("backoffice.registry.facets.pending")}
                        options={PENDING.map((reason) => ({ value: reason, label: t(`backoffice.registry.pending.${reason}`), count: reasons.data?.[reason] }))}
                        selected={pending ? [pending] : []}
                        onChange={select("pending")}
                    />
                </aside>
                <div className="grow min-w-0">
                    <Table<Entry>
                        rowKey="id"
                        size="small"
                        scroll={{ x: "max-content" }}
                        loading={query.isFetching}
                        dataSource={query.data?.data}
                        locale={query.isError ? { emptyText: <Alert type="error" showIcon message={(query.error as Error).message} /> } : undefined}
                        onRow={(entry) => ({ onClick: () => setOpen(entry), className: "cursor-pointer" })}
                        onChange={(_, __, sorter) => onSort(sorter)}
                        pagination={{
                            current: page,
                            pageSize: size,
                            total: query.data?.meta.total,
                            showSizeChanger: true,
                            pageSizeOptions: [20, 50, 100],
                            showTotal: (total) => t("backoffice.registry.total", { total: format.number(total) }),
                            onChange: (nextPage, nextSize) => update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                        }}
                        columns={[
                            { title: t("backoffice.registry.columns.iri"), key: "key", sorter: true, sortOrder: order("key"), render: (_, entry) => <Iri entry={entry} /> },
                            {
                                title: t("backoffice.registry.columns.type"),
                                render: (_, entry) =>
                                    entry.attributes.type ? (
                                        <span>
                                            <Tag className="!me-1">{t(`backoffice.registry.types.${entry.attributes.type}`, entry.attributes.type)}</Tag>
                                            {nameLabel(entry)}
                                        </span>
                                    ) : (
                                        "—"
                                    ),
                            },
                            { title: t("backoffice.registry.columns.kind"), key: "kind", sorter: true, sortOrder: order("kind"), render: (_, entry) => entry.attributes.kind },
                            { title: t("backoffice.registry.columns.source"), render: (_, entry) => entry.attributes.source },
                            { title: t("backoffice.registry.columns.language"), render: (_, entry) => dash(entry.attributes.language) },
                            { title: t("backoffice.registry.columns.date"), key: "date", sorter: true, sortOrder: order("date"), render: (_, entry) => dash(entry.attributes.date) },
                            { title: t("backoffice.registry.columns.number"), render: (_, entry) => <span style={MONO}>{dash(entry.attributes.number)}</span> },
                            { title: t("backoffice.registry.columns.title"), render: (_, entry) => <span className="line-clamp-1 max-w-96">{dash(entry.attributes.title)}</span> },
                            { title: t("backoffice.registry.columns.status"), render: (_, entry) => <StatusTag entry={entry} /> },
                        ]}
                    />
                </div>
            </div>
            )}
            <Drawer open={!!open} onClose={() => setOpen(null)} size={560} title={open ? <Iri entry={open} /> : null}>
                {open && (
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-wrap gap-3">
                            {open.attributes.url && (
                                <a href={open.attributes.url} target="_blank" rel="noreferrer">
                                    {t("backoffice.registry.openSource")}
                                </a>
                            )}
                            {drawerLinks && <Link to={drawerLinks.text}>{t("backoffice.registry.openText")}</Link>}
                            {drawerLinks && <Link to={drawerLinks.issue}>{t("backoffice.registry.openIssue")}</Link>}
                            {drawerLinks && <Link to={drawerLinks.act}>{t("backoffice.registry.openAct")}</Link>}
                            {drawerLinks && <Link to={drawerLinks.entries}>{t("backoffice.registry.openEntries")}</Link>}
                        </div>
                        <Descriptions
                            size="small"
                            bordered
                            column={1}
                            items={[
                                { key: "status", label: t("backoffice.registry.columns.status"), children: <StatusTag entry={open} /> },
                                { key: "kind", label: t("backoffice.registry.columns.kind"), children: open.attributes.kind },
                                { key: "key", label: t("backoffice.registry.fields.key"), children: <span style={MONO}>{open.attributes.key}</span> },
                                { key: "source", label: t("backoffice.registry.columns.source"), children: open.attributes.source },
                                { key: "type", label: t("backoffice.registry.columns.type"), children: open.attributes.type ? t(`backoffice.registry.types.${open.attributes.type}`, open.attributes.type) : "—" },
                                { key: "name", label: t("backoffice.registry.fields.name"), children: open.attributes.name ? `${nameLabel(open)} (${open.attributes.name})` : "—" },
                                { key: "actor", label: t("backoffice.registry.fields.actor"), children: dash(open.attributes.actor) },
                                { key: "pending", label: t("backoffice.registry.facets.pending"), children: open.attributes.pending.map((reason) => t(`backoffice.registry.pending.${reason}`)).join(", ") || "—" },
                                { key: "work", label: t("backoffice.registry.fields.work"), children: <span style={MONO}>{dash(open.attributes.work)}</span> },
                                { key: "expression", label: t("backoffice.registry.fields.expression"), children: <span style={MONO}>{dash(open.attributes.expression)}</span> },
                                { key: "language", label: t("backoffice.registry.columns.language"), children: dash(open.attributes.language) },
                                { key: "date", label: t("backoffice.registry.columns.date"), children: dash(open.attributes.date) },
                                { key: "version", label: t("backoffice.registry.fields.version"), children: dash(open.attributes.version) },
                                { key: "number", label: t("backoffice.registry.columns.number"), children: <span style={MONO}>{dash(open.attributes.number)}</span> },
                                { key: "title", label: t("backoffice.registry.columns.title"), children: dash(open.attributes.title) },
                                {
                                    key: "url",
                                    label: t("backoffice.registry.fields.url"),
                                    children: open.attributes.url ? (
                                        <a href={open.attributes.url} target="_blank" rel="noreferrer" style={MONO}>
                                            {open.attributes.url}
                                        </a>
                                    ) : (
                                        "—"
                                    ),
                                },
                                { key: "file", label: t("backoffice.registry.fields.file"), children: <span style={MONO}>{dash(open.attributes.file)}</span> },
                                { key: "seenAt", label: t("backoffice.registry.fields.seenAt"), children: open.attributes.seenAt ? format.moment(open.attributes.seenAt) : "—" },
                                { key: "updatedAt", label: t("backoffice.registry.fields.updatedAt"), children: open.attributes.updatedAt ? format.moment(open.attributes.updatedAt) : "—" },
                            ]}
                        />
                    </div>
                )}
            </Drawer>
        </div>
    );
}
