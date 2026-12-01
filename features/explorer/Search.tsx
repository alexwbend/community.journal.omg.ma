import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Segmented } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../services/i18n/format";
import Entries from "./Entries";
import { get, type Collection, type Entry } from "./api";

const SIZE = 20;

// The texts whose title contains what was typed, newest issues first.
export default function Search() {
    const { t } = useTranslation();
    const format = useFormat();
    const [parameters, setParameters] = useSearchParams();
    const title = parameters.get("title") ?? "";
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const page = Number(parameters.get("page")) || 1;
    const [draft, setDraft] = useState(title);

    const query = useQuery({
        queryKey: ["explorer", "search", language, title, page],
        enabled: title !== "",
        queryFn: () =>
            get<Collection<Entry>>("/entries", {
                "filter[language]": language,
                "filter[title]": title,
                "page[number]": String(page),
                "page[size]": String(SIZE),
            }),
        placeholderData: keepPreviousData,
    });

    function update(next: { title?: string; language?: string; page?: number }) {
        const merged = { title, language, page, ...next };
        const result = new URLSearchParams();
        if (merged.title) result.set("title", merged.title);
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        setParameters(result);
    }

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <div className="flex flex-col gap-1">
                <Link to="/explorer" className="text-sm text-neutral-500">
                    {t("explorer.heading")}
                </Link>
                <h1 className="text-2xl">{t("explorer.search")}</h1>
            </div>
            <Input.Search
                size="large"
                placeholder={t("explorer.searchTexts")}
                allowClear
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onSearch={(value) => update({ title: value.trim(), page: 1 })}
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
                {query.data && <span className="text-neutral-500">{t("explorer.results", { total: format.number(query.data.meta.total) })}</span>}
            </div>
            {title !== "" && (
                <Entries
                    issue
                    entries={query.data?.data}
                    loading={query.isFetching}
                    pagination={{ current: page, pageSize: SIZE, total: query.data?.meta.total, onChange: (next) => update({ page: next }) }}
                />
            )}
        </div>
    );
}
