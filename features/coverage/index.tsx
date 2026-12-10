import { useQuery } from "@tanstack/react-query";
import { Button, Table, type TableProps } from "antd";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import PageHeader from "../../components/PageHeader";
import { API } from "../../services/api";
import { locale } from "../../services/i18n";
import { useFormat } from "../../services/i18n/format";
import Layout from "../site/Layout";

// The Akoma Ntoso document types the registry counts, in the order they are shown. The labels
// are the landing page's (landing.counts.type.*): the same vocabulary, the same words.
const TYPES = ["act", "judgment", "bill", "debate", "debateReport", "statement", "doc", "officialGazette"] as const;
// The registry's identity statuses (resources/registry.ts STATUSES), and the languages it records.
const STATUSES = ["identified", "identity-pending", "type-unknown"] as const;
const LANGUAGES = ["ar", "fr", "en"] as const;

// One row of GET /registry/counts: a combination of type, name, source, kind, language and
// status, with how many documents it holds.
interface Count {
    documentType: string | null;
    source: string;
    kind: string;
    language: string | null;
    status: string;
    count: number;
}

interface Source {
    source: string;
    total: number;
    statuses: Record<string, number>;
}

interface Coverage {
    total: number;
    identified: number;
    statuses: Record<string, number>;
    types: Record<string, number>;
    languages: Record<string, number>;
    kinds: Record<string, number>;
    sources: Source[];
}

// The registry folded into what the page reports. Nothing is kept as a constant: every figure
// comes from the api's counts.
async function counts(): Promise<Coverage> {
    const response = await fetch(`${API}/registry/counts`, { headers: { Accept: "application/vnd.api+json" } });
    if (!response.ok) throw new Error(`Failed to load the counts: ${response.status}`);
    const body = await response.json();
    if (!Array.isArray(body?.data)) throw new Error("No counts");
    const result: Coverage = { total: 0, identified: 0, statuses: {}, types: {}, languages: {}, kinds: {}, sources: [] };
    const sources = new Map<string, Source>();
    for (const row of body.data as { attributes: Count }[]) {
        const { documentType, source, kind, language, status, count } = row.attributes;
        const fold = (record: Record<string, number>, key: string) => (record[key] = (record[key] ?? 0) + count);
        result.total += count;
        if (status === "identified") result.identified += count;
        fold(result.statuses, status);
        fold(result.types, documentType ?? "other");
        fold(result.languages, language ?? "unknown");
        fold(result.kinds, kind);
        const entry = sources.get(source) ?? { source, total: 0, statuses: {} };
        entry.total += count;
        fold(entry.statuses, status);
        sources.set(source, entry);
    }
    result.sources = [...sources.values()].sort((left, right) => right.total - left.total);
    return result;
}

function Figure(properties: { label: string; value: string; large?: boolean }) {
    return (
        <div className="flex flex-col gap-1">
            <span className={`tabular-nums font-semibold leading-none ${properties.large ? "text-5xl" : "text-2xl"}`}>{properties.value}</span>
            <span style={{ color: "var(--muted)" }}>{properties.label}</span>
        </div>
    );
}

function Section(properties: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4">
            <h2 className="text-xl font-semibold">{properties.title}</h2>
            {properties.children}
        </section>
    );
}

// The corpus's coverage as the registry records it: what each source brought in, how much of it
// carries an identity, and the types and languages the documents span.
export default function Coverage() {
    const { t, i18n } = useTranslation();
    const format = useFormat();
    const query = useQuery({ queryKey: ["coverage", "registry-counts"], queryFn: counts, retry: false });
    const percent = useMemo(
        () => new Intl.NumberFormat(locale(i18n.resolvedLanguage ?? i18n.language), { style: "percent", maximumFractionDigits: 1 }),
        [i18n.resolvedLanguage, i18n.language],
    );

    const columns: TableProps<Source>["columns"] = [
        { title: t("coverage.source.source"), dataIndex: "source", key: "source" },
        { title: t("coverage.source.total"), dataIndex: "total", key: "total", align: "end", render: (value: number) => format.number(value) },
        ...STATUSES.map((status) => ({
            title: t(`coverage.status.${status}`),
            key: status,
            align: "end" as const,
            render: (_: unknown, row: Source) => format.number(row.statuses[status] ?? 0),
        })),
    ];

    let body: ReactNode;
    if (query.isPending) {
        body = <p style={{ color: "var(--muted)" }}>{t("coverage.loading")}</p>;
    } else if (query.isError) {
        body = (
            <div className="flex flex-wrap items-center gap-4" role="alert" style={{ color: "var(--fail)" }}>
                <span>{t("coverage.error")}</span>
                <Button onClick={() => query.refetch()}>{t("coverage.retry")}</Button>
            </div>
        );
    } else {
        const data = query.data;
        const share = data.total === 0 ? percent.format(0) : percent.format(data.identified / data.total);
        const other = data.types.other ?? 0;
        body = (
            <>
                <div className="flex flex-wrap gap-x-12 gap-y-6">
                    <Figure large label={t("coverage.summary.documents")} value={format.number(data.total)} />
                    <Figure large label={t("coverage.summary.identified")} value={share} />
                    <Figure large label={t("coverage.summary.sources")} value={format.number(data.sources.length)} />
                </div>
                <p style={{ color: "var(--muted)" }}>
                    {t("coverage.summary.identifiedShare", { share, identified: format.number(data.identified), total: format.number(data.total) })}
                </p>
                <Section title={t("coverage.status.title")}>
                    <div className="flex flex-wrap gap-x-12 gap-y-6">
                        {STATUSES.map((status) => (
                            <Figure key={status} label={t(`coverage.status.${status}`)} value={format.number(data.statuses[status] ?? 0)} />
                        ))}
                    </div>
                </Section>
                <Section title={t("coverage.source.title")}>
                    <Table<Source> rowKey="source" dataSource={data.sources} columns={columns} pagination={false} size="small" scroll={{ x: true }} />
                </Section>
                <Section title={t("coverage.type.title")}>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
                        {TYPES.map((type) => (
                            <Figure key={type} label={t(`landing.counts.type.${type}`)} value={format.number(data.types[type] ?? 0)} />
                        ))}
                        {other > 0 && <Figure label={t("landing.counts.type.other")} value={format.number(other)} />}
                    </div>
                </Section>
                <Section title={t("coverage.language.title")}>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
                        {LANGUAGES.map((language) => (
                            <Figure key={language} label={t(`coverage.language.${language}`)} value={format.number(data.languages[language] ?? 0)} />
                        ))}
                        {(data.languages.unknown ?? 0) > 0 && (
                            <Figure label={t("coverage.language.unknown")} value={format.number(data.languages.unknown ?? 0)} />
                        )}
                    </div>
                </Section>
                <Section title={t("coverage.kind.title")}>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
                        {Object.entries(data.kinds)
                            .sort((left, right) => right[1] - left[1])
                            .map(([kind, count]) => (
                                <Figure key={kind} label={kind} value={format.number(count)} />
                            ))}
                    </div>
                </Section>
            </>
        );
    }

    return (
        <Layout>
            <PageHeader size="hero" title={t("coverage.hero.title")} description={t("coverage.hero.text")} />
            {body}
        </Layout>
    );
}
