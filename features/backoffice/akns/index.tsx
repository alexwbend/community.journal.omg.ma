// The acts over the whole corpus: every Akoma Ntoso document core converted or imported, with the
// mechanical gate that judged it (validity against the schema, fidelity both ways) and who converted
// it. A row opens its act in the review screen — the PDF beside the rendered document.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Input, Segmented, Select, Table, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { API } from "../../../services/api";
import { useFormat } from "../../../services/i18n/format";
import { textPath } from "../texts";
import PageHeader from "../../../components/PageHeader";

// One act of the corpus (/akns). Its document is the text's other face.
interface Act {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        valid: boolean;
        fidelity: number;
        precision: number;
        source: string;
        type: string;
        textNumber: string | null;
        date: string | null;
        title: string | null;
    };
}

interface Page {
    data: Act[];
    meta: { total: number };
}

// The gate's verdict lists worst first, and below the fold of a page the same order as the corpus.
const SORTS = ["-issue,position", "issue,position", "fidelity", "-fidelity"] as const;

export default function Akns() {
    const { t } = useTranslation();
    const format = useFormat();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const valid = ["true", "false"].includes(parameters.get("valid") ?? "") ? (parameters.get("valid") as string) : undefined;
    const sort = (SORTS as readonly string[]).includes(parameters.get("sort") ?? "") ? parameters.get("sort")! : SORTS[0];
    const title = parameters.get("title") ?? "";
    // A row of the registry deep-links one act: its issue and position.
    const issue = parameters.get("issue") ?? "";
    const position = parameters.get("position") ?? "";
    const [draft, setDraft] = useState(title);

    const query = useQuery({
        queryKey: ["akns", language, page, size, valid, sort, title, issue, position],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/akns", API);
            url.search = new URLSearchParams({
                "filter[language]": language,
                ...(valid ? { "filter[valid]": valid } : {}),
                ...(title ? { "filter[title]": title } : {}),
                ...(issue ? { "filter[issue]": issue } : {}),
                ...(position ? { "filter[position]": position } : {}),
                sort,
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load acts: ${response.status}`);
            return body;
        },
        placeholderData: keepPreviousData,
    });

    type Filters = { language: string; page: number; size: number; valid?: string; sort: string; title: string; issue: string; position: string };

    function update(next: Partial<Filters>) {
        const merged: Filters = { language, page, size, valid, sort, title, issue, position, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.valid) result.set("valid", merged.valid);
        if (merged.sort !== SORTS[0]) result.set("sort", merged.sort);
        if (merged.title) result.set("title", merged.title);
        if (merged.issue) result.set("issue", merged.issue);
        if (merged.position) result.set("position", merged.position);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.akns.heading")}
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
                        {(issue || position) && (
                            <Tag closable onClose={() => update({ issue: "", position: "", page: 1 })}>
                                {[language, issue, position].filter(Boolean).join("/")}
                            </Tag>
                        )}
                    </>
                }
                actions={
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <Select<string>
                                className="w-44"
                                allowClear
                                placeholder={t("backoffice.akns.validity")}
                                value={valid}
                                options={[
                                    { value: "true", label: t("act.gate.valid") },
                                    { value: "false", label: t("act.gate.invalid") },
                                ]}
                                onChange={(value) => update({ valid: value, page: 1 })}
                            />
                            <Select<string>
                                className="w-44"
                                allowClear
                                placeholder={t("backoffice.akns.order")}
                                value={sort === SORTS[0] ? undefined : sort}
                                options={[
                                    { value: "fidelity", label: t("backoffice.akns.fidelityAscending") },
                                    { value: "-fidelity", label: t("backoffice.akns.fidelityDescending") },
                                ]}
                                onChange={(value) => update({ sort: value ?? SORTS[0], page: 1 })}
                            />
                            <Input.Search
                                className="w-60"
                                placeholder={t("backoffice.entries.title")}
                                allowClear
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                onSearch={(value) => update({ title: value.trim(), page: 1 })}
                            />
                        </div>
                    </>
                }
            />
            <Table<Act>
                rowKey="id"
                size="middle"
                scroll={{ x: "max-content" }}
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: <Alert type="error" showIcon message={(query.error as Error).message} /> } : undefined}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: query.data?.meta.total,
                    showSizeChanger: true,
                    showTotal: (total) => t("backoffice.akns.total", { total: format.number(total) }),
                    onChange: (nextPage, nextSize) => update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.entries.issue"),
                        render: (_, { attributes }) => (
                            <Link to={`/backoffice/gazette/${attributes.language}/${encodeURIComponent(attributes.issue)}?tab=entries`}>
                                {attributes.issue}
                            </Link>
                        ),
                    },
                    { title: "#", align: "end", render: (_, { attributes }) => attributes.position },
                    {
                        title: t("backoffice.entries.type"),
                        render: (_, { attributes }) => (attributes.type ? <Tag>{attributes.type}</Tag> : "–"),
                    },
                    {
                        title: t("backoffice.entries.textNumber"),
                        render: (_, { attributes }) => <span dir="ltr">{attributes.textNumber ?? "–"}</span>,
                    },
                    {
                        title: t("backoffice.entries.title"),
                        render: (_, row) => (
                            <Link to={`${textPath(row.attributes.language, row.attributes.issue, row.attributes.position)}?view=akn`}>
                                <div dir="auto" className="max-w-xl whitespace-normal">
                                    {row.attributes.title ?? row.id}
                                </div>
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.akns.gate"),
                        render: (_, { attributes }) => <Tag color={attributes.valid ? "green" : "red"}>{attributes.valid ? t("act.gate.valid") : t("act.gate.invalid")}</Tag>,
                    },
                    {
                        title: t("act.gate.fidelity"),
                        align: "end",
                        render: (_, { attributes }) => <span>{format.number(attributes.fidelity)}%</span>,
                    },
                    {
                        title: t("act.gate.precision"),
                        align: "end",
                        render: (_, { attributes }) => <span>{format.number(attributes.precision)}%</span>,
                    },
                    {
                        title: t("backoffice.akns.convertedBy"),
                        render: (_, { attributes }) => <Tag>{attributes.source}</Tag>,
                    },
                ]}
            />
        </div>
    );
}
