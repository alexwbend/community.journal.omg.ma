import { API } from "../../../services/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Segmented, Select, Table, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import StateTag, { STATES, type State } from "./state";
import FlagTag, { type OpenFlag, SEVERITY_ORDER, useRules } from "../flags/tags";
import PageHeader from "../../../components/PageHeader";

// A text as the api lists it (JSON:API resource without its lines, see openapi.yaml).
export interface Text {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        type: string;
        textNumber: string | null;
        date: string | null;
        title: string | null;
        pdfStart: number | null;
        pdfEnd: number | null;
        located: string | null;
        chars: number | null;
        lineCount: number | null;
        articles: number | null;
        imagePages: number | null;
        opening: string | null;
        closing: string | null;
        checks: OpenFlag[];
        state: State;
        source: string | null;
        vision: boolean;
    };
    relationships?: {
        // The text's converted act, when one is stored: the gate's verdict and who converted it
        // (the document itself at /akns/…/xml, its rendering at …/akn.html).
        akn?: {
            data: { type: "akns"; id: string };
            meta: { valid: boolean; fidelity: number; precision: number; source: string };
        };
    };
}

interface Page {
    data: Text[];
    meta: { total: number };
}

// Where a text is read and reviewed.
export function textPath(language: string, issue: string, position: number) {
    return `/backoffice/texts/${language}/${encodeURIComponent(issue)}/${position}`;
}

// The texts core has extracted, or located, across issues: the place to review what failed its checks.
export default function Texts() {
    const { t } = useTranslation();
    const format = useFormat();
    const { rules } = useRules();
    // The text rules (a subject's rules, worst rule first), as the check select offers them.
    const textRules = rules
        ?.filter((rule) => rule.subject === "text")
        .sort((left, right) => (SEVERITY_ORDER[left.severity] ?? 9) - (SEVERITY_ORDER[right.severity] ?? 9) || left.code.localeCompare(right.code));
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const state = (STATES as readonly string[]).includes(parameters.get("state") ?? "") ? (parameters.get("state") as State) : undefined;
    const requested = parameters.get("check");
    const check = requested && (textRules === undefined || textRules.some((rule) => rule.code === requested)) ? requested : undefined;
    const vision = ["true", "false"].includes(parameters.get("vision") ?? "") ? (parameters.get("vision") as string) : undefined;
    const title = parameters.get("title") ?? "";
    const [draft, setDraft] = useState(title);

    const query = useQuery({
        queryKey: ["texts", language, page, size, state, check, vision, title],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/texts", API);
            url.search = new URLSearchParams({
                "filter[language]": language,
                ...(state ? { "filter[state]": state } : {}),
                ...(check ? { "filter[check]": check } : {}),
                ...(vision ? { "filter[vision]": vision } : {}),
                ...(title ? { "filter[title]": title } : {}),
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load texts: ${response.status}`);
            return body;
        },
        placeholderData: keepPreviousData,
    });

    type Filters = { language: string; page: number; size: number; state?: string; check?: string; vision?: string; title: string };

    function update(next: Partial<Filters>) {
        const merged: Filters = { language, page, size, state, check, vision, title, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.state) result.set("state", merged.state);
        if (merged.check) result.set("check", merged.check);
        if (merged.vision) result.set("vision", merged.vision);
        if (merged.title) result.set("title", merged.title);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.texts.heading")}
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
                                placeholder={t("backoffice.texts.state")}
                                value={state}
                                options={STATES.map((value) => ({ value, label: t(`backoffice.texts.states.${value}`) }))}
                                onChange={(value) => update({ state: value, page: 1 })}
                            />
                            <Select<string>
                                className="w-56"
                                allowClear
                                placeholder={t("backoffice.texts.check")}
                                value={check}
                                options={(textRules ?? []).map((rule) => ({ value: rule.code, label: t(`backoffice.flags.codes.${rule.code}`) }))}
                                onChange={(value) => update({ check: value, page: 1 })}
                            />
                            <Select<string>
                                className="w-44"
                                allowClear
                                placeholder={t("backoffice.texts.reading")}
                                value={vision}
                                options={[
                                    { value: "false", label: t("backoffice.texts.readings.layer") },
                                    { value: "true", label: t("backoffice.texts.readings.vision") },
                                ]}
                                onChange={(value) => update({ vision: value, page: 1 })}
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
            <Table<Text>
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
                    showTotal: (total) => t("backoffice.texts.total", { total: format.number(total) }),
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
                        render: (_, { attributes }) => (
                            <Link to={textPath(attributes.language, attributes.issue, attributes.position)}>
                                <div dir="auto" className="max-w-xl whitespace-normal">
                                    {attributes.title ?? t("backoffice.texts.untitled")}
                                </div>
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.texts.pdfPages"),
                        render: (_, { attributes }) => (
                            <span dir="ltr">
                                {attributes.pdfStart ?? "–"}
                                {attributes.pdfEnd !== null && attributes.pdfEnd !== attributes.pdfStart ? `–${attributes.pdfEnd}` : ""}
                            </span>
                        ),
                    },
                    {
                        title: t("backoffice.texts.lines"),
                        align: "end",
                        render: (_, { attributes }) => (attributes.lineCount === null ? "–" : format.number(attributes.lineCount)),
                    },
                    {
                        title: t("backoffice.texts.state"),
                        render: (_, { attributes }) => <StateTag state={attributes.state} />,
                    },
                    {
                        title: t("backoffice.texts.check"),
                        render: (_, { attributes }) => (
                            <div className="flex flex-wrap gap-1 max-w-xs">
                                {attributes.checks.map((flag, index) => (
                                    <FlagTag key={`${flag.code}-${index}`} flag={flag} />
                                ))}
                            </div>
                        ),
                    },
                    {
                        title: t("backoffice.texts.reading"),
                        render: (_, { attributes }) => t(`backoffice.texts.readings.${attributes.vision ? "vision" : "layer"}`),
                    },
                ]}
            />
        </div>
    );
}
