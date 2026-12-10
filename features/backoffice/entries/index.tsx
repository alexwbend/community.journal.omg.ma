import { Input, Segmented, Select, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import Entries from "./Table";
import { SEVERITY_ORDER, useRules } from "../flags/tags";
import PageHeader from "../../../components/PageHeader";

// The types most entries carry (core/services/index/types.ts holds the whole vocabulary). They are French
// words whatever the edition, and shown as stored.
const TYPES = ["dahir", "loi", "loi organique", "décret", "décret-loi", "arrêté", "arrêté conjoint", "décision", "circulaire", "avis", "erratum", "other"];

// "any" stands for every flagged entry, whatever the flag.
const ANY = "any";

// Every entry of every index, across issues: the place to look for a text by its number or title, and to
// review what the verification flagged.
export default function Index() {
    const { t } = useTranslation();
    const [parameters, setParameters] = useSearchParams();
    const { rules } = useRules();
    // The entry rules (a subject's rules, worst rule first), as the flag select offers them.
    const entryRules = rules
        ?.filter((rule) => rule.subject === "entry")
        .sort((left, right) => (SEVERITY_ORDER[left.severity] ?? 9) - (SEVERITY_ORDER[right.severity] ?? 9) || left.code.localeCompare(right.code));
    const requested = parameters.get("flag");
    const flag = requested === ANY || (entryRules?.some((rule) => rule.code === requested) ?? false) ? (requested as string) : undefined;
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const language = parameters.get("language") === "fr" ? "fr" : "ar";
    const type = parameters.get("type") ?? undefined;
    const title = parameters.get("title") ?? "";
    const number = parameters.get("number") ?? "";
    // A row of the registry deep-links its issue's entries.
    const issue = parameters.get("issue") ?? "";
    const [titleDraft, setTitleDraft] = useState(title);
    const [numberDraft, setNumberDraft] = useState(number);

    type State = { language: string; page: number; size: number; type?: string; flag?: string; title: string; number: string; issue: string };

    function update(next: Partial<State>) {
        const merged: State = { language, page, size, type, flag, title, number, issue, ...next };
        const result = new URLSearchParams();
        if (merged.language !== "ar") result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.type) result.set("type", merged.type);
        if (merged.flag) result.set("flag", merged.flag);
        if (merged.title) result.set("title", merged.title);
        if (merged.number) result.set("number", merged.number);
        if (merged.issue) result.set("issue", merged.issue);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.entries.heading")}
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
                        {issue && (
                            <Tag closable onClose={() => update({ issue: "", page: 1 })}>
                                {[language, issue].join("/")}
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
                                placeholder={t("backoffice.entries.type")}
                                value={type}
                                options={TYPES.map((value) => ({ value, label: value }))}
                                onChange={(value) => update({ type: value, page: 1 })}
                            />
                            <Select<string>
                                className="w-52"
                                allowClear
                                placeholder={t("backoffice.entries.flags")}
                                value={flag}
                                options={[
                                    { value: ANY, label: t("backoffice.entries.anyFlag") },
                                    ...(entryRules ?? []).map((rule) => ({ value: rule.code, label: t(`backoffice.flags.codes.${rule.code}`) })),
                                ]}
                                onChange={(value) => update({ flag: value, page: 1 })}
                            />
                            <Input.Search
                                className="w-44"
                                placeholder={t("backoffice.entries.textNumber")}
                                allowClear
                                value={numberDraft}
                                onChange={(event) => setNumberDraft(event.target.value)}
                                onSearch={(value) => update({ number: value.trim(), page: 1 })}
                            />
                            <Input.Search
                                className="w-60"
                                placeholder={t("backoffice.entries.title")}
                                allowClear
                                value={titleDraft}
                                onChange={(event) => setTitleDraft(event.target.value)}
                                onSearch={(value) => update({ title: value.trim(), page: 1 })}
                            />
                        </div>
                    </>
                }
            />
            <Entries
                issue
                page={page}
                size={size}
                onPage={(nextPage, nextSize) => update({ page: nextPage, size: nextSize })}
                parameters={{
                    "filter[language]": language,
                    ...(issue ? { "filter[issue]": issue } : {}),
                    ...(type ? { "filter[type]": type } : {}),
                    ...(flag === ANY ? { "filter[flagged]": "true" } : flag ? { "filter[flag]": flag } : {}),
                    ...(number ? { "filter[textNumber]": number } : {}),
                    ...(title ? { "filter[title]": title } : {}),
                }}
            />
        </div>
    );
}
