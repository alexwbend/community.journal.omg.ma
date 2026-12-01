import { API } from "../../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Result, Space, Spin, Tabs, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router";
import { useFormat } from "../../../../services/i18n/format";
import Center from "../../../../components/Center";
import AkomaNtoso from "./AkomaNtoso";
import Read from "./Read";
import Entries from "../../entries/Table";

// The issue resource of the api (JSON:API, see openapi.yaml).
export interface Issue {
    id: string;
    attributes: {
        language: string;
        number: string;
        date: string;
        sourceId: number;
        seenAt: string;
        status: "listed" | "changed" | "unlisted";
        changedAt: string | null;
        index: "pending" | "ok" | "none" | "review" | "error";
        indexSource: string | null;
        entries: number;
        flaggedEntries: number;
        createdAt: string;
    };
    links: { self: string; source: string; archive: string };
    meta: { archived: boolean };
}

const STATUS_COLORS = { listed: "success", changed: "warning", unlisted: "default" } as const;

async function request(path: string): Promise<Issue> {
    const response = await fetch(new URL(path, API), { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Request failed: ${response.status}`);
    return body.data;
}

// A Bulletin officiel issue: its PDF (the R2 copy, or sgg.gov.ma until core archives it) and its readings.
export default function Issue() {
    const { t } = useTranslation();
    const format = useFormat();
    const { language = "", number = "" } = useParams();
    const identifier = `${language}/${number}`;
    // The open tab is kept in the URL (?tab=entries), so a link can point at one.
    const [parameters, setParameters] = useSearchParams();
    const tab = parameters.get("tab") ?? "preview";
    const [entriesPage, setEntriesPage] = useState({ page: 1, size: 50 });

    const query = useQuery({
        queryKey: ["issue", identifier],
        queryFn: () => request(`/issues/${encodeURIComponent(language)}/${encodeURIComponent(number)}`),
    });

    if (query.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }

    if (query.isError) {
        return (
            <Result
                status="404"
                title={`${t("backoffice.issue.issueNumber", { number })} (${language})`}
                subTitle={query.error.message}
                extra={<Link to="/backoffice/gazette">{t("backoffice.issue.back")}</Link>}
            />
        );
    }

    const issue = query.data;
    const { attributes, links } = issue;
    const archived = issue.meta.archived;
    const preview = archived ? links.archive : links.source;

    return (
        <div className="h-full flex flex-col gap-4">
            <header className="flex items-center justify-between gap-4">
                <div className="flex flex-col">
                    <Link to="/backoffice/gazette" className="text-xs text-neutral-500">
                        {t("backoffice.issue.gazette")}
                    </Link>
                    <h1 className="text-xl">
                        {t("backoffice.issue.issueNumber", { number: attributes.number })} <Tag>{t(`common.editions.${language === "fr" ? "fr" : "ar"}`)}</Tag>{" "}
                        <span className="text-neutral-500 text-base">{format.day(attributes.date)}</span>
                    </h1>
                </div>
                <Space>
                    <Button href={links.source} target="_blank" rel="noopener noreferrer">
                        sgg.gov.ma
                    </Button>
                    <Button
                        href={links.archive}
                        target="_blank"
                        rel="noopener noreferrer"
                        disabled={!archived}
                    >
                        {t("backoffice.issue.archivedCopy")}
                    </Button>
                </Space>
            </header>
            <Tabs
                activeKey={tab}
                onChange={(key) => setParameters(key === "preview" ? {} : { tab: key }, { replace: true })}
                items={[
                    {
                        key: "preview",
                        label: t("backoffice.issue.preview"),
                        children: (
                            <div className="flex flex-col gap-2 h-[calc(100vh-10rem)]">
                                {!archived && (
                                    <Alert
                                        type="warning"
                                        showIcon
                                        message={t("backoffice.issue.notArchivedPreview")}
                                    />
                                )}
                                <iframe
                                    key={preview}
                                    src={preview}
                                    title={t("backoffice.issue.issueNumber", { number: attributes.number })}
                                    className="w-full grow border-none"
                                />
                            </div>
                        ),
                    },
                    {
                        key: "entries",
                        label: (
                            <span className="inline-flex items-center gap-2">
                                {t("backoffice.issue.entries", { count: attributes.entries })}
                                {attributes.flaggedEntries > 0 && (
                                    <Tag color="warning" className="me-0">
                                        {t("backoffice.gazette.flagged", { count: attributes.flaggedEntries })}
                                    </Tag>
                                )}
                            </span>
                        ),
                        children:
                            attributes.entries === 0 ? (
                                <Alert type="info" showIcon message={t(`backoffice.issue.noEntries.${attributes.index}`)} />
                            ) : (
                                <Entries
                                    page={entriesPage.page}
                                    size={entriesPage.size}
                                    onPage={(page, size) => setEntriesPage({ page, size })}
                                    parameters={{ "filter[language]": language, "filter[issue]": attributes.number, sort: "position" }}
                                />
                            ),
                    },
                    {
                        key: "read",
                        label: t("backoffice.issue.read"),
                        children: language !== "ar" ? (
                            <Alert type="info" showIcon message={t("backoffice.issue.arabicOnly")} />
                        ) : archived ? (
                            <Read language={language} number={attributes.number} />
                        ) : (
                            <Alert type="info" showIcon message={t("backoffice.issue.notArchivedTransform")} />
                        ),
                    },
                    {
                        key: "akn",
                        label: t("backoffice.issue.akn"),
                        children: language !== "ar" ? (
                            <Alert type="info" showIcon message={t("backoffice.issue.arabicOnly")} />
                        ) : archived ? (
                            <AkomaNtoso language={language} number={attributes.number} />
                        ) : (
                            <Alert type="info" showIcon message={t("backoffice.issue.notArchivedTransform")} />
                        ),
                    },
                    {
                        key: "details",
                        label: t("backoffice.issue.details"),
                        children: (
                            <Descriptions
                                bordered
                                column={1}
                                items={[
                                    { key: "number", label: t("backoffice.issue.fields.number"), children: attributes.number },
                                    { key: "date", label: t("backoffice.issue.fields.date"), children: format.day(attributes.date) },
                                    { key: "id", label: t("backoffice.issue.fields.sourceId"), children: attributes.sourceId },
                                    {
                                        key: "source",
                                        label: t("backoffice.issue.fields.source"),
                                        children: (
                                            <a href={links.source} target="_blank" rel="noopener noreferrer">
                                                {links.source}
                                            </a>
                                        ),
                                    },
                                    {
                                        key: "archive",
                                        label: t("backoffice.issue.fields.archive"),
                                        children: archived ? (
                                            <a href={links.archive} target="_blank" rel="noopener noreferrer">
                                                {links.archive}
                                            </a>
                                        ) : (
                                            <Tag color="warning">{t("backoffice.issue.notArchived")}</Tag>
                                        ),
                                    },
                                    { key: "status", label: t("backoffice.issue.fields.status"), children: <Tag color={STATUS_COLORS[attributes.status]}>{t(`backoffice.issue.statuses.${attributes.status}`)}</Tag> },
                                    { key: "created", label: t("backoffice.issue.fields.created"), children: format.moment(attributes.createdAt) },
                                    { key: "seen", label: t("backoffice.issue.fields.seen"), children: format.moment(attributes.seenAt) },
                                    ...(attributes.changedAt
                                        ? [{ key: "changed", label: t("backoffice.issue.fields.changed"), children: <Tag color="warning">{format.moment(attributes.changedAt)}</Tag> }]
                                        : []),
                                ]}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
}
