import { API } from "../../../services/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Segmented, Table } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";

// An issue as the api serves it (JSON:API resource, see openapi.yaml), reduced to what the table shows.
interface Issue {
    id: string;
    attributes: { language: string; number: string; date: string };
    links: { source: string };
}

interface Page {
    data: Issue[];
    meta: { total: number };
}

// Bulletin officiel issues of one edition, acquired by core from sgg.gov.ma.
export default function Gazette() {
    const { t } = useTranslation();
    const format = useFormat();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const search = parameters.get("search") ?? "";
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const [draft, setDraft] = useState(search);

    const query = useQuery({
        queryKey: ["issues", language, page, size, search],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/issues", API);
            url.search = new URLSearchParams({
                "filter[language]": language,
                ...(search ? { "filter[number]": search } : {}),
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            if (!response.ok) throw new Error(`Failed to load issues: ${response.status}`);
            return response.json();
        },
        placeholderData: keepPreviousData,
    });

    function update(next: { language?: string; page?: number; size?: number; search?: string }) {
        const merged = { language, page, size, search, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.search) result.set("search", merged.search);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <h1 className="text-xl">{t("backoffice.gazette.title")}</h1>
                    <Segmented
                        value={language}
                        options={[
                            { label: t("common.editions.ar"), value: "ar" },
                            { label: t("common.editions.fr"), value: "fr" },
                        ]}
                        onChange={(value) => update({ language: value, page: 1 })}
                    />
                </div>
                <Input.Search
                    className="max-w-xs"
                    placeholder={t("backoffice.gazette.searchPlaceholder")}
                    allowClear
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onSearch={(value) => update({ search: value.trim(), page: 1 })}
                />
            </div>
            <Table<Issue>
                rowKey="id"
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
                        width: 140,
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
                        title: t("backoffice.gazette.pdf"),
                        width: 100,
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
