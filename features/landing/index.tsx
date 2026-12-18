import { useQuery } from "@tanstack/react-query";
import { Button, Timeline } from "antd";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { API } from "../../services/api";
import { locale } from "../../services/i18n";
import { useFormat } from "../../services/i18n/format";
import Layout from "../site/Layout";
import { Mark } from "../../components/shell/Brand";

// The Akoma Ntoso document types the registry counts, in the order they are shown.
const TYPES = ["act", "judgment", "bill", "debate", "debateReport", "statement", "doc", "officialGazette"] as const;

const SOURCE_CODE = "https://github.com/openmoroccangovernment/journal.omg.ma";

// The worked example: dahir n° 1-14-146, in Bulletin officiel n° 6291 (published 2014-09-15).
const EXAMPLE_IRI = "/akn/ma/act/dahir/2014-08-22/1-14-146/ara@2014-09-15";
const EXAMPLE_DATE = "2014-09-15";

type Counts = { total: number; identified: number; types: Record<string, number>; sources: Record<string, number> };

// GET /registry/counts (JSON:API): one row per combination of type, name, source, kind, language
// and status. Folded here into the totals the page shows; nothing is kept as a constant.
async function counts(): Promise<Counts> {
    const response = await fetch(`${API}/registry/counts`, { headers: { Accept: "application/vnd.api+json" } });
    if (!response.ok) throw new Error(`Failed to load the counts: ${response.status}`);
    const body = await response.json();
    if (!Array.isArray(body?.data)) throw new Error("No counts");
    const result: Counts = { total: 0, identified: 0, types: {}, sources: {} };
    for (const row of body.data) {
        const { documentType, source, status, count } = row.attributes;
        result.total += count;
        if (status === "identified") result.identified += count;
        const type = documentType ?? "other";
        result.types[type] = (result.types[type] ?? 0) + count;
        result.sources[source] = (result.sources[source] ?? 0) + count;
    }
    return result;
}

function Figure(properties: { label: string; value: string; large?: boolean }) {
    return (
        <div className="flex flex-col gap-1">
            <span className={`tabular-nums font-medium leading-none ${properties.large ? "text-5xl" : "text-2xl"}`}>{properties.value}</span>
            <span className="label">{properties.label}</span>
        </div>
    );
}

function Section(properties: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-5 border-t border-[var(--line)] pt-8">
            <h2 className="label m-0">{properties.title}</h2>
            {properties.children}
        </section>
    );
}

function CountsStrip() {
    const { t, i18n } = useTranslation();
    const format = useFormat();
    const query = useQuery({ queryKey: ["landing", "registry-counts"], queryFn: counts, retry: false });
    const percent = useMemo(
        () => new Intl.NumberFormat(locale(i18n.resolvedLanguage ?? i18n.language), { style: "percent", maximumFractionDigits: 1 }),
        [i18n.resolvedLanguage, i18n.language],
    );

    let body: ReactNode;
    if (query.isPending) {
        body = <p style={{ color: "var(--muted)" }}>{t("landing.counts.loading")}</p>;
    } else if (query.isError) {
        body = (
            <div className="flex flex-wrap items-center gap-4" role="alert" style={{ color: "var(--fail)" }}>
                <span>{t("landing.counts.error")}</span>
                <Button onClick={() => query.refetch()}>{t("landing.counts.retry")}</Button>
            </div>
        );
    } else {
        const data = query.data;
        const other = data.types.other ?? 0;
        const sources = Object.entries(data.sources).sort((a, b) => b[1] - a[1]);
        body = (
            <div className="flex flex-col gap-6">
                <div className="flex flex-wrap gap-x-12 gap-y-6">
                    <Figure large label={t("landing.counts.total")} value={format.number(data.total)} />
                    <Figure large label={t("landing.counts.identified")} value={data.total === 0 ? percent.format(0) : percent.format(data.identified / data.total)} />
                </div>
                <p style={{ color: "var(--muted)" }}>
                    {t("landing.counts.identifiedShare", {
                        share: data.total === 0 ? percent.format(0) : percent.format(data.identified / data.total),
                        identified: format.number(data.identified),
                        total: format.number(data.total),
                    })}
                </p>
                <div className="flex flex-col gap-2">
                    <h3 className="label m-0">{t("landing.counts.types")}</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
                        {TYPES.map((type) => (
                            <Figure key={type} label={t(`landing.counts.type.${type}`)} value={format.number(data.types[type] ?? 0)} />
                        ))}
                        {other > 0 && <Figure label={t("landing.counts.type.other")} value={format.number(other)} />}
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <h3 className="label m-0">{t("landing.counts.sources")}</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
                        {sources.map(([source, count]) => (
                            <Figure key={source} label={source} value={format.number(count)} />
                        ))}
                    </div>
                </div>
            </div>
        );
    }
    return <Section title={t("landing.counts.title")}>{body}</Section>;
}

function Example() {
    const { t } = useTranslation();
    const format = useFormat();
    const date = format.day(EXAMPLE_DATE);
    const iri = <Link to="/explorer/ar/6291/1" className="iri break-all">{EXAMPLE_IRI}</Link>;
    return (
        <Section title={t("landing.example.title")}>
            <p className="max-w-3xl">{t("landing.example.text", { date })}</p>
            <p className="law" lang="ar" dir="rtl">{t("landing.example.titleAr")}</p>
            <div>
                <Timeline
                    items={[
                        { content: <Link to="/explorer/ar/6291/1">{t("landing.example.step.gazetteAr", { date })}</Link> },
                        { content: <Link to="/explorer/fr/6291/1">{t("landing.example.step.gazetteFr", { date })}</Link> },
                        {
                            content: (
                                <div className="flex flex-col gap-1">
                                    <span>{t("landing.example.step.act")}</span>
                                    {iri}
                                </div>
                            ),
                        },
                        { content: t("landing.example.step.references") },
                    ]}
                />
            </div>
        </Section>
    );
}

export default function Landing() {
    const { t } = useTranslation();
    const METHOD = ["provenance", "graph", "eurovoc", "rules", "gate"] as const;

    return (
        <Layout>
            <section className="pt-10 md:pt-16 pb-6 flex flex-col items-center text-center">
                <Mark size={72} />
                <h1 dir="auto" className="mt-8 mb-0 max-w-[720px] text-[28px] leading-[1.25] md:text-[40px] md:leading-[1.2] italic font-medium tracking-[-0.01em]">
                    {t("landing.hero.title")}
                </h1>
                <p className="mt-6 mb-0 max-w-[560px] text-[19px] md:text-[21px] leading-[1.6] text-[var(--muted)]">{t("landing.hero.text")}</p>
                <p className="hero-release mt-8 mb-0">{t("landing.hero.release")}</p>
            </section>
            <CountsStrip />
            <Example />
            <Section title={t("landing.method.title")}>
                <ul className="list-disc ps-5 flex flex-col gap-1 max-w-3xl">
                    {METHOD.map((line) => <li key={line}>{t(`landing.method.${line}`)}</li>)}
                </ul>
            </Section>
            <Section title={t("whitepaper.heading")}>
                <p className="max-w-3xl">{t("whitepaper.lead")}</p>
                <div>
                    <Link to="/whitepaper"><Button>{t("landing.links.whitepaper")}</Button></Link>
                </div>
            </Section>
            <Section title={t("landing.links.title")}>
                <div className="flex flex-wrap gap-3">
                    <Link to="/explorer"><Button type="primary">{t("landing.links.explorer")}</Button></Link>
                    <Link to="/whitepaper"><Button>{t("landing.links.whitepaper")}</Button></Link>
                    <Link to="/coverage"><Button>{t("common.coverage")}</Button></Link>
                    {/* The api's own page, not a file: Swagger UI over the OpenAPI description
                        (index.ts "/docs"), interactivity instead of a download. */}
                    <Button href={`${API}/docs`} target="_blank">{t("landing.links.api")}</Button>
                    <Button href={SOURCE_CODE} target="_blank">{t("landing.links.source")}</Button>
                </div>
            </Section>
        </Layout>
    );
}
