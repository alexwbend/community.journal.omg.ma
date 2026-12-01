import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, List, Segmented } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useFormat } from "../../services/i18n/format";
import { get, issuePath, type Collection, type Issue } from "./api";

const SIZE = 20;

// The explorer's front page: the issues of the Bulletin officiel, newest first, and a search of its texts.
export default function Explorer() {
    const { t } = useTranslation();
    const format = useFormat();
    const navigate = useNavigate();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const number = parameters.get("number") ?? "";
    const [draft, setDraft] = useState(number);

    const query = useQuery({
        queryKey: ["explorer", "issues", language, page, number],
        queryFn: () =>
            get<Collection<Issue>>("/issues", {
                "filter[language]": language,
                ...(number ? { "filter[number]": number } : {}),
                "page[number]": String(page),
                "page[size]": String(SIZE),
            }),
        placeholderData: keepPreviousData,
    });

    function update(next: { language?: string; page?: number; number?: string }) {
        const merged = { language, page, number, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.number) result.set("number", merged.number);
        setParameters(result);
    }

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <div className="flex flex-col gap-2">
                <h1 className="text-2xl">{t("explorer.heading")}</h1>
                <p className="text-neutral-500">{t("explorer.lead")}</p>
            </div>
            <Input.Search
                size="large"
                placeholder={t("explorer.searchTexts")}
                allowClear
                onSearch={(value) => value.trim() && navigate(`/explorer/search?${new URLSearchParams({ title: value.trim(), language })}`)}
            />
            <div className="flex flex-wrap items-center justify-between gap-4">
                <Segmented
                    value={language}
                    options={[
                        { label: t("common.editions.ar"), value: "ar" },
                        { label: t("common.editions.fr"), value: "fr" },
                    ]}
                    onChange={(value) => update({ language: value, page: 1 })}
                />
                <Input.Search
                    className="max-w-xs"
                    placeholder={t("explorer.issueSearch")}
                    allowClear
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onSearch={(value) => update({ number: value.trim(), page: 1 })}
                />
            </div>
            <List<Issue>
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: t("explorer.unavailable") } : undefined}
                pagination={{
                    current: page,
                    pageSize: SIZE,
                    total: query.data?.meta.total,
                    showSizeChanger: false,
                    align: "center",
                    showTotal: (total) => t("explorer.issuesTotal", { total: format.number(total) }),
                    onChange: (next) => update({ page: next }),
                }}
                renderItem={({ attributes }) => (
                    <List.Item>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 w-full">
                            <Link to={issuePath(attributes.language, attributes.number)} className="text-base">
                                {t("explorer.issueNumber", { number: attributes.number })}
                            </Link>
                            <span className="text-neutral-500">
                                {format.day(attributes.date)}
                                {attributes.entries > 0 && ` · ${t("explorer.textsCount", { total: format.number(attributes.entries) })}`}
                            </span>
                        </div>
                    </List.Item>
                )}
            />
        </div>
    );
}
