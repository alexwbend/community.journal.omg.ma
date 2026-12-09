import { API } from "../../../services/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Segmented, Select, Table, Tag, Tooltip } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import PageHeader from "../../../components/PageHeader";

const STATUSES = ["listed", "changed", "unlisted"] as const;
const LAYERS = ["text", "scan", "mixed"] as const;
const INDEXES = ["pending", "ok", "none", "review", "error"] as const;

type Status = (typeof STATUSES)[number];
type Layer = (typeof LAYERS)[number];
type Index = (typeof INDEXES)[number];

const STATUS_COLORS: Record<Status, string> = { listed: "default", changed: "warning", unlisted: "error" };
const INDEX_COLORS: Record<Index, string> = { pending: "default", ok: "success", none: "default", review: "warning", error: "error" };

// An issue as the api serves it (JSON:API resource, see openapi.yaml), reduced to what the table shows.
interface Issue {
    id: string;
    attributes: {
        language: string;
        number: string;
        date: string;
        seenAt: string;
        status: Status;
        change: { number?: string; date?: string; url?: string } | null;
        pages: number | null;
        layer: Layer | null;
        index: Index;
        indexSource: string | null;
        entries: number;
        flaggedEntries: number;
    };
    links: { source: string };
}

interface Page {
    data: Issue[];
    meta: { total: number };
}

// A filter's value from the URL, kept only when it is one of the values the api accepts.
function among<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
    return (allowed as readonly string[]).includes(value ?? "") ? (value as T) : undefined;
}

// Bulletin officiel issues of one edition, as core stored them: how sgg.gov.ma lists each issue, and what the
// pipeline has read of it so far (pages, text layer, index). The filters find what needs review.
export default function Gazette() {
    const { t } = useTranslation();
    const format = useFormat();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const search = parameters.get("search") ?? "";
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const status = among(parameters.get("status"), STATUSES);
    const layer = among(parameters.get("layer"), LAYERS);
    const index = among(parameters.get("index"), INDEXES);
    const [draft, setDraft] = useState(search);

    const query = useQuery({
        queryKey: ["issues", language, page, size, search, status, layer, index],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/issues", API);
            url.search = new URLSearchParams({
                "filter[language]": language,
                ...(search ? { "filter[number]": search } : {}),
                ...(status ? { "filter[status]": status } : {}),
                ...(layer ? { "filter[layer]": layer } : {}),
                ...(index ? { "filter[index]": index } : {}),
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            if (!response.ok) throw new Error(`Failed to load issues: ${response.status}`);
            return response.json();
        },
        placeholderData: keepPreviousData,
    });

    type State = { language: string; page: number; size: number; search: string; status?: string; layer?: string; index?: string };

    function update(next: Partial<State>) {
        const merged: State = { language, page, size, search, status, layer, index, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.search) result.set("search", merged.search);
        if (merged.status) result.set("status", merged.status);
        if (merged.layer) result.set("layer", merged.layer);
        if (merged.index) result.set("index", merged.index);
        setParameters(result);
    }

    // What sgg.gov.ma lists now for a changed issue, next to what core keeps.
    function change(issue: Issue): string {
        const listed = issue.attributes.change;
        if (!listed) return "";
        const parts = [listed.number, listed.date ? format.day(listed.date) : undefined, listed.url];
        return t("backoffice.gazette.changedHint", { change: parts.filter(Boolean).join(" · ") });
    }

    // One filter of the list; `label` names a value in the current language.
    function filter<T extends string>(name: "status" | "layer" | "index", value: T | undefined, values: readonly T[], label: (value: T) => string) {
        return (
            <Select<T>
                className="w-40"
                allowClear
                placeholder={t(`backoffice.gazette.filters.${name}`)}
                value={value}
                options={values.map((entry) => ({ value: entry, label: label(entry) }))}
                onChange={(next) => update({ [name]: next, page: 1 })}
            />
        );
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.gazette.title")}
                meta={
                    <>
                        <Segmented
                            value={language}
                            options={[
                                { label: t("common.editions.ar"), value: "ar" },
                                { label: t("common.editions.fr"), value: "fr" },
                            ]}
                            onChange={(value) => update({ language: value, page: 1 })}
                        />
                    </>
                }
                actions={
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            {filter("status", status, STATUSES, (value) => t(`backoffice.issue.statuses.${value}`))}
                            {filter("layer", layer, LAYERS, (value) => t(`backoffice.gazette.layers.${value}`))}
                            {filter("index", index, INDEXES, (value) => t(`backoffice.gazette.indexes.${value}`))}
                            <Input.Search
                                className="max-w-xs"
                                placeholder={t("backoffice.gazette.searchPlaceholder")}
                                allowClear
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                onSearch={(value) => update({ search: value.trim(), page: 1 })}
                            />
                        </div>
                    </>
                }
            />
            <Table<Issue>
                rowKey="id"
                size="middle"
                scroll={{ x: "max-content" }}
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: (query.error as Error).message } : undefined}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: query.data?.meta.total,
                    showSizeChanger: true,
                    showTotal: (total) => t("backoffice.gazette.total", { total: format.number(total) }),
                    onChange: (nextPage, nextSize) =>
                        update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.gazette.number"),
                        render: (_, issue) => (
                            <Link to={`/backoffice/gazette/${language}/${encodeURIComponent(issue.attributes.number)}`}>
                                {issue.attributes.number}
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.gazette.date"),
                        render: (_, issue) => format.day(issue.attributes.date),
                    },
                    {
                        title: t("backoffice.gazette.status"),
                        render: (_, issue) => (
                            <Tooltip title={change(issue)}>
                                <Tag color={STATUS_COLORS[issue.attributes.status]}>
                                    {t(`backoffice.issue.statuses.${issue.attributes.status}`)}
                                </Tag>
                            </Tooltip>
                        ),
                    },
                    {
                        title: t("backoffice.gazette.seen"),
                        render: (_, issue) => format.moment(issue.attributes.seenAt),
                    },
                    {
                        title: t("backoffice.gazette.pages"),
                        align: "end",
                        render: (_, issue) => (issue.attributes.pages === null ? "–" : format.number(issue.attributes.pages)),
                    },
                    {
                        title: t("backoffice.gazette.layer"),
                        render: (_, issue) =>
                            issue.attributes.layer ? (
                                <Tag>{t(`backoffice.gazette.layers.${issue.attributes.layer}`)}</Tag>
                            ) : (
                                <span className="text-[var(--muted)]">{t("backoffice.gazette.notInspected")}</span>
                            ),
                    },
                    {
                        title: t("backoffice.gazette.index"),
                        render: (_, issue) => (
                            <Tooltip title={issue.attributes.indexSource ?? ""}>
                                <Tag color={INDEX_COLORS[issue.attributes.index]}>
                                    {t(`backoffice.gazette.indexes.${issue.attributes.index}`)}
                                </Tag>
                            </Tooltip>
                        ),
                    },
                    {
                        title: t("backoffice.gazette.entries"),
                        align: "end",
                        render: (_, issue) =>
                            issue.attributes.entries === 0 ? (
                                "–"
                            ) : (
                                <span className="inline-flex items-center gap-2">
                                    {format.number(issue.attributes.entries)}
                                    {issue.attributes.flaggedEntries > 0 && (
                                        <Tag color="warning" className="me-0">
                                            {t("backoffice.gazette.flagged", { count: issue.attributes.flaggedEntries })}
                                        </Tag>
                                    )}
                                </span>
                            ),
                    },
                    {
                        title: t("backoffice.gazette.pdf"),
                        render: (_, issue) => (
                            <a href={issue.links.source} target="_blank" rel="noopener noreferrer">
                                {t("backoffice.gazette.open")}
                            </a>
                        ),
                    },
                ]}
            />
        </div>
    );
}
