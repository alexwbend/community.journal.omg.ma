import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Button, Result, Spin } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import Center from "../../components/Center";
import { useFormat } from "../../services/i18n/format";
import Entries from "./Entries";
import { get, pdf, type Collection, type Entry, type Issue as Resource } from "./api";

const SIZE = 50;

// An issue of the Bulletin officiel: its contents, in the order of its table of contents.
export default function Issue() {
    const { t } = useTranslation();
    const format = useFormat();
    const { language = "", number = "" } = useParams();
    const [page, setPage] = useState(1);

    const issue = useQuery({
        queryKey: ["explorer", "issue", language, number],
        queryFn: () => get<{ data: Resource }>(`/issues/${encodeURIComponent(language)}/${encodeURIComponent(number)}`),
    });
    const entries = useQuery({
        queryKey: ["explorer", "entries", language, number, page],
        queryFn: () =>
            get<Collection<Entry>>("/entries", {
                "filter[language]": language,
                "filter[issue]": number,
                sort: "position",
                "page[number]": String(page),
                "page[size]": String(SIZE),
            }),
        placeholderData: keepPreviousData,
    });

    if (issue.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }
    if (issue.isError) {
        return <Result status="404" title={t("explorer.issueNumber", { number })} subTitle={t("explorer.issueNotFound")} extra={<Link to="/explorer">{t("explorer.back")}</Link>} />;
    }

    const { attributes } = issue.data.data;

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-1">
                    <Link to={`/explorer${language === "fr" ? "?language=fr" : ""}`} className="text-sm text-neutral-500">
                        {t("explorer.heading")}
                    </Link>
                    <h1 className="text-2xl">{t("explorer.issueNumber", { number: attributes.number })}</h1>
                    <span className="text-neutral-500">
                        {t(`common.editions.${language === "fr" ? "fr" : "ar"}`)} · {format.day(attributes.date)}
                    </span>
                </div>
                <Button href={pdf(issue.data.data)} target="_blank" rel="noopener noreferrer">
                    {t("explorer.pdf")}
                </Button>
            </div>
            {attributes.entries === 0 ? (
                <Alert type="info" showIcon message={t("explorer.noContents")} />
            ) : (
                <Entries
                    entries={entries.data?.data}
                    loading={entries.isFetching}
                    pagination={{ current: page, pageSize: SIZE, total: entries.data?.meta.total, onChange: setPage }}
                />
            )}
        </div>
    );
}
