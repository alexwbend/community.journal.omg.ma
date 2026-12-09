// The rule companions of the corpus, reviewed: every LegalRuleML document core converted, with
// the mechanical gate's verdict beside it — the schema's validity, the grounding in the
// provisions of its own act, the deontic confinement — and what each companion states (its
// obligations, permissions, prohibitions). A row opens the text's rule view (`?view=rules`),
// where the document itself is read beside the act it interprets.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Input, Segmented, Select, Space, Spin, Table, Tag, Tooltip, Typography } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { API } from "../../../services/api";
import { useFormat } from "../../../services/i18n/format";
import { textPath } from "../texts";
import PageHeader from "../../../components/PageHeader";

// One rule companion (the /rules resource), with the act's readable face repeated.
export interface Rule {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        valid: boolean;
        schemaError: string | null;
        grounded: boolean;
        confined: boolean;
        obligations: number;
        permissions: number;
        prohibitions: number;
        documents: number;
        source: string;
        type: string;
        textNumber: string | null;
        date: string | null;
        title: string | null;
    };
}

interface Page {
    data: Rule[];
    meta: { total: number };
}

export function rulePath(language: string, issue: string, position: number): string {
    return `${textPath(language, issue, position)}?view=rules`;
}

export function useRuleDocument(language: string, issue: string, position: string | number) {
    const suffix = `${encodeURIComponent(language)}/${encodeURIComponent(issue)}/${encodeURIComponent(String(position))}`;
    return useQuery({
        queryKey: ["rule", language, issue, String(position)],
        queryFn: async (): Promise<Rule> => {
            const response = await fetch(new URL(`/rules/${suffix}`, API), { headers: { Accept: "application/vnd.api+json" } })
            if (!response.ok) throw new Error(`${response.status}`)
            const body = await response.json()
            return body.data
        },
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
    })
}

export default function Rules() {
    const { t } = useTranslation();
    const format = useFormat();
    const [parameters, setParameters] = useSearchParams();
    const [search, setSearch] = useState("");

    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const valid = ["true", "false"].includes(parameters.get("valid") ?? "") ? parameters.get("valid") : undefined;
    const title = parameters.get("title") ?? "";

    const query = useQuery({
        queryKey: ["rules", language, page, size, valid, title],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/rules", API);
            url.search = new URLSearchParams({
                "filter[language]": language,
                ...(valid ? { "filter[valid]": valid } : {}),
                ...(title ? { "filter[title]": title } : {}),
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load the companions: ${response.status}`);
            return body;
        },
        placeholderData: keepPreviousData,
    });

    function update(next: { language?: string; page?: number; size?: number; valid?: string; title?: string }) {
        const merged = { language, page, size, valid, title, ...next }
        const result = new URLSearchParams()
        if (merged.language !== "ar") result.set("language", merged.language)
        if (merged.page > 1) result.set("page", String(merged.page))
        if (merged.size !== 20) result.set("size", String(merged.size))
        if (merged.valid) result.set("valid", merged.valid)
        if (merged.title) result.set("title", merged.title)
        const settled = new URLSearchParams(result)
        setParameters(result)
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.rules.heading")}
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
                            <Input.Search
                                className="w-60"
                                placeholder={t("backoffice.entries.title")}
                                allowClear
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                onSearch={(value) => update({ title: value.trim(), page: 1 })}
                            />
                        </div>
                    </>
                }
            />
            <Table<Rule>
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
                    showTotal: (total) => t("backoffice.rules.total", { total: format.number(total) }),
                    onChange: (nextPage, nextSize) => update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.entries.issue"),
                        render: (_, { attributes }) => (
                            <Link to={`/backoffice/gazette/${attributes.language}/${encodeURIComponent(attributes.issue)}?tab=entries`}>{attributes.issue}</Link>
                        ),
                    },
                    { title: "#", align: "end", render: (_, { attributes }) => attributes.position },
                    {
                        title: t("backoffice.entries.title"),
                        render: (_, { attributes }) => (
                            <Link to={rulePath(attributes.language, attributes.issue, attributes.position)}>
                                <div dir="auto" className="max-w-xl whitespace-normal">
                                    {attributes.title ?? attributes.textNumber ?? `${attributes.language}/${attributes.issue}#${attributes.position}`}
                                </div>
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.rules.gate"),
                        render: (_, { attributes }) => (
                            <Space wrap>
                                <Tag color={attributes.valid ? "green" : "red"}>{attributes.valid ? t("act.gate.valid") : t("act.gate.invalid")}</Tag>
                                <Tooltip title={t("backoffice.rules.groundedExplains")}>
                                    <Tag color={attributes.grounded ? "green" : "orange"}>{t("backoffice.rules.grounded")}</Tag>
                                </Tooltip>
                                <Tooltip title={t("backoffice.rules.confinedExplains")}>
                                    <Tag color={attributes.confined ? "green" : "orange"}>{t("backoffice.rules.confined")}</Tag>
                                </Tooltip>
                            </Space>
                        ),
                    },
                    {
                        title: t("backoffice.rules.reading"),
                        render: (_, { attributes }) => (
                            <Space wrap>
                                <Tooltip title={t("backoffice.rules.obligations")}>
                                    <Tag color="blue">{attributes.obligations}</Tag>
                                </Tooltip>
                                <Tooltip title={t("backoffice.rules.permissions")}>
                                    <Tag color="green">{attributes.permissions}</Tag>
                                </Tooltip>
                                <Tooltip title={t("backoffice.rules.prohibitions")}>
                                    <Tag color="red">{attributes.prohibitions}</Tag>
                                </Tooltip>
                                <Typography.Text type="secondary">· {t("backoffice.rules.templates", { count: attributes.documents })}</Typography.Text>
                            </Space>
                        ),
                    },
                    { title: t("backoffice.rules.convertedBy"), render: (_, { attributes }) => <Tag>{attributes.source}</Tag> },
                ]}
            />
        </div>
    );
}
