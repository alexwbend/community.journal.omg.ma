import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Button, Spin } from "antd";
import { useState } from "react";
import Unavailable from "../../components/Unavailable";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import Center from "../../components/Center";
import { useFormat } from "../../services/i18n/format";
import Entries from "./Entries";
import { get, pdf, type Collection, type Entry, type Issue as Resource } from "./api";
import PageHeader from "../../components/PageHeader";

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
        return <Unavailable label="404" title={t("explorer.issueNumber", { number })} text={t("explorer.issueNotFound")} extra={<Link to="/explorer">{t("explorer.back")}</Link>} />;
    }

    const { attributes } = issue.data.data;

    return (
        <div className="max-w-4xl mx-auto flex flex-col gap-6">
            <PageHeader
                back={{ to: `/explorer${language === "fr" ? "?language=fr" : ""}`, label: t("explorer.heading") }}
                title={t("explorer.issueNumber", { number: attributes.number })}
                description={`${t(`common.editions.${language === "fr" ? "fr" : "ar"}`)} · ${format.day(attributes.date)}`}
                actions={
                    <Button href={pdf(issue.data.data)} target="_blank" rel="noopener noreferrer">
                        {t("explorer.pdf")}
                    </Button>
                }
            />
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
