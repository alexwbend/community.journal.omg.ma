import { API } from "../../../services/api";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Descriptions, Table, Tag, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import StateTag, { type State } from "../texts/state";

// The verification rules an entry can fail (core/services/index/verify.ts).
export const FLAGS = [
    "type-unknown",
    "number-missing",
    "number-shape",
    "number-year",
    "date-missing",
    "date-after-issue",
    "date-too-old",
    "page-outside",
    "page-backwards",
    "page-range",
    "title-missing",
    "page-unconfirmed",
] as const;

export type Flag = (typeof FLAGS)[number];

// An entry as the api serves it (JSON:API resource, see openapi.yaml).
export interface Entry {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        section: string | null;
        type: string;
        issuer: string | null;
        textNumber: string | null;
        date: string | null;
        hijriDate: string | null;
        title: string | null;
        printedStart: number;
        printedEnd: number | null;
        pageNote: string | null;
        raw: string | null;
        source: string;
        flags: Flag[];
    };
    // The text the entry announces, once core has located or extracted it.
    relationships: { text: { data: { id: string } | null; meta?: { state: State } } };
}

interface Page {
    data: Entry[];
    meta: { total: number };
}

interface Properties {
    // Query parameters of GET /entries besides paging, e.g. { "filter[language]": "ar", sort: "position" }.
    parameters: Record<string, string>;
    page: number;
    size: number;
    onPage: (page: number, size: number) => void;
    // Whether to show the issue each entry belongs to (not on an issue's own page).
    issue?: boolean;
}

// Entries of the issues' indexes: one row per text listed in a table of contents, with the verification
// flags it carries. The row expands to what the index line said beyond the columns.
export default function Entries(properties: Properties) {
    const { t } = useTranslation();
    const format = useFormat();
    const { parameters, page, size } = properties;

    const query = useQuery({
        queryKey: ["entries", parameters, page, size],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/entries", API);
            url.search = new URLSearchParams({
                ...parameters,
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load entries: ${response.status}`);
            return body;
        },
        placeholderData: keepPreviousData,
    });

    return (
        <Table<Entry>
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
                showTotal: (total) => t("backoffice.entries.total", { total: format.number(total) }),
                onChange: (nextPage, nextSize) => properties.onPage(nextSize !== size ? 1 : nextPage, nextSize),
            }}
            expandable={{
                expandedRowRender: ({ attributes }) => (
                    <Descriptions
                        size="small"
                        column={1}
                        items={[
                            { key: "raw", label: t("backoffice.entries.fields.raw"), children: <span dir="auto">{attributes.raw ?? "–"}</span> },
                            { key: "section", label: t("backoffice.entries.fields.section"), children: <span dir="auto">{attributes.section ?? "–"}</span> },
                            { key: "issuer", label: t("backoffice.entries.fields.issuer"), children: <span dir="auto">{attributes.issuer ?? "–"}</span> },
                            { key: "hijri", label: t("backoffice.entries.fields.hijriDate"), children: attributes.hijriDate ?? "–" },
                            { key: "note", label: t("backoffice.entries.fields.pageNote"), children: attributes.pageNote ?? "–" },
                            { key: "source", label: t("backoffice.entries.fields.source"), children: attributes.source },
                        ]}
                    />
                ),
            }}
            columns={[
                ...(properties.issue
                    ? [
                          {
                              title: t("backoffice.entries.issue"),
                              render: (_: unknown, { attributes }: Entry) => (
                                  <Link to={`/backoffice/gazette/${attributes.language}/${encodeURIComponent(attributes.issue)}?tab=entries`}>
                                      {attributes.issue}
                                  </Link>
                              ),
                          },
                      ]
                    : []),
                {
                    title: "#",
                    align: "end" as const,
                    render: (_, { attributes }) => attributes.position,
                },
                {
                    title: t("backoffice.entries.type"),
                    render: (_, { attributes }) => (attributes.type ? <Tag>{attributes.type}</Tag> : "–"),
                },
                {
                    title: t("backoffice.entries.textNumber"),
                    render: (_, { attributes }) => <span dir="ltr">{attributes.textNumber ?? "–"}</span>,
                },
                {
                    title: t("backoffice.entries.date"),
                    render: (_, { attributes }) => (attributes.date ? format.day(attributes.date) : "–"),
                },
                {
                    title: t("backoffice.entries.title"),
                    render: (_, { attributes }) => (
                        <div dir="auto" className="max-w-xl whitespace-normal">
                            {attributes.title ?? "–"}
                        </div>
                    ),
                },
                {
                    title: t("backoffice.entries.pages"),
                    render: (_, { attributes }) => (
                        <span dir="ltr">
                            {attributes.printedStart}
                            {attributes.printedEnd !== null && attributes.printedEnd !== attributes.printedStart ? `–${attributes.printedEnd}` : ""}
                        </span>
                    ),
                },
                {
                    title: t("backoffice.entries.text"),
                    render: (_, { attributes, relationships }) =>
                        relationships.text.data && relationships.text.meta ? (
                            <Link to={`/backoffice/texts/${attributes.language}/${encodeURIComponent(attributes.issue)}/${attributes.position}`}>
                                <StateTag state={relationships.text.meta.state} />
                            </Link>
                        ) : (
                            "–"
                        ),
                },
                {
                    title: t("backoffice.entries.flags"),
                    render: (_, { attributes }) => (
                        <div className="flex flex-wrap gap-1">
                            {attributes.flags.map((flag) => (
                                <Tooltip key={flag} title={t(`backoffice.entries.flagHints.${flag}`)}>
                                    <Tag color="warning" className="me-0">
                                        {t(`backoffice.entries.flagNames.${flag}`)}
                                    </Tag>
                                </Tooltip>
                            ))}
                        </div>
                    ),
                },
            ]}
        />
    );
}
