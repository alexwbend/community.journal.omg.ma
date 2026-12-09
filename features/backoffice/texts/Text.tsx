import { API } from "../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Result, Segmented, Spin, Tag } from "antd";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router";
import Act from "../../../components/Act";
import Review from "../rules/Review"
import { useRuleDocument } from "../rules"
import Split from "../../../components/Split";
import Center from "../../../components/Center";
import { useFormat } from "../../../services/i18n/format";
import type { Text as Listed } from ".";
import StateTag from "./state";
import FlagTag from "../flags/tags";
import { ExportOutlined } from "@ant-design/icons";
import PageHeader from "../../../components/PageHeader";

// A text with its lines (the single resource of the api, see openapi.yaml).
interface Text extends Listed {
    attributes: Listed["attributes"] & { lines: string[] };
    links: { self: string; body: string };
}

async function request<T>(path: string): Promise<T> {
    const response = await fetch(new URL(path, API), { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Request failed: ${response.status}`);
    return body.data;
}

// A text beside the pages of the issue it was read from: the screen where an extraction is reviewed.
export default function Text() {
    const { t } = useTranslation();
    const format = useFormat();
    const { language = "", number = "", position = "" } = useParams();
    const suffix = `${encodeURIComponent(language)}/${encodeURIComponent(number)}`;
    // The act and rule views are shareable addresses (`?view=akn`, `?view=rules`).
    const [searchParameters, setSearchParameters] = useSearchParams();
    const rule = useRuleDocument(language, number, position);

    const text = useQuery({
        queryKey: ["text", language, number, position],
        queryFn: () => request<Text>(`/texts/${suffix}/${encodeURIComponent(position)}`),
    });
    // The issue gives the PDF: the archived copy, or sgg.gov.ma's until core has archived it.
    const issue = useQuery({
        queryKey: ["issue", `${language}/${number}`],
        queryFn: () => request<{ links: { source: string; archive: string }; meta: { archived: boolean } }>(`/issues/${suffix}`),
    });

    if (text.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }

    if (text.isError) {
        return <Result status="404" title={`${number} #${position}`} subTitle={text.error.message} extra={<Link to="/backoffice/texts">{t("backoffice.texts.back")}</Link>} />;
    }

    const { attributes, links } = text.data;
    const act = text.data.relationships?.akn ?? null;
    const view = searchParameters.get("view") === "akn" && act ? "akn" : searchParameters.get("view") === "rules" && rule.data ? "rules" : "text";
    const pdf = issue.data ? (issue.data.meta.archived ? issue.data.links.archive : issue.data.links.source) : undefined;
    const pages = attributes.pdfStart === null ? "–" : attributes.pdfEnd !== null && attributes.pdfEnd !== attributes.pdfStart ? `${attributes.pdfStart}–${attributes.pdfEnd}` : String(attributes.pdfStart);

    // The document of the chosen view: it runs on the page's own scroll, whatever its length.
    const content =
        view === "rules" && rule.data ? (
            <Review language={language} number={number} position={position} rule={rule.data} />
        ) : view === "akn" && act ? (
            <Act
                language={language}
                number={number}
                position={position}
                meta={act.meta}
                textHref={(target) => `/backoffice/texts/${target.language}/${encodeURIComponent(target.issue)}/${encodeURIComponent(target.position)}`}
            />
        ) : attributes.lines.length === 0 ? (
            <Alert type="info" showIcon message={t(`backoffice.texts.empty.${attributes.state === "needs-vision" ? "vision" : "pending"}`)} />
        ) : (
            <div dir={language === "ar" ? "rtl" : "ltr"} lang={language} className="law border border-[var(--line)] p-4 whitespace-pre-wrap">
                {attributes.lines.join("\n")}
            </div>
        );

    return (
        <div className="flex flex-col gap-4 min-w-0">
            <header className="flex flex-col gap-3 min-w-0">
                <nav className="text-sm text-[var(--muted)] flex flex-wrap items-center gap-1.5">
                    <Link to="/backoffice/texts" className="!text-[var(--muted)] hover:!text-[var(--ink)]">{t("backoffice.texts.heading")}</Link>
                    <span>/</span>
                    <Link to={`/backoffice/gazette/${language}/${encodeURIComponent(number)}?tab=entries`} className="!text-[var(--muted)] hover:!text-[var(--ink)]">
                        {t("backoffice.issue.issueNumber", { number })}
                    </Link>
                    <span>/</span>
                    <span>#{attributes.position}</span>
                </nav>
                <PageHeader
                    title={attributes.title ?? t("backoffice.texts.untitled")}
                    actions={
                        <Button href={new URL(links.body, API).toString()} target="_blank" rel="noopener noreferrer" icon={<ExportOutlined />}>
                            {t("backoffice.texts.plain")}
                        </Button>
                    }
                />
                <div className="flex flex-wrap items-center gap-2">
                    {attributes.type && <Tag className="!me-0">{attributes.type}</Tag>}
                    {attributes.textNumber && <span dir="ltr">{attributes.textNumber}</span>}
                    {attributes.date && <span className="text-[var(--muted)]">{format.day(attributes.date)}</span>}
                    <StateTag state={attributes.state} />
                    {attributes.checks.map((flag, index) => (
                        <FlagTag key={`${flag.code}-${index}`} flag={flag} />
                    ))}
                </div>
            </header>
            <Descriptions
                size="small"
                column={{ xs: 1, md: 3 }}
                items={[
                    { key: "pages", label: t("backoffice.texts.pdfPages"), children: <span dir="ltr">{pages}</span> },
                    { key: "located", label: t("backoffice.texts.located"), children: attributes.located ?? "–" },
                    { key: "reading", label: t("backoffice.texts.reading"), children: `${t(`backoffice.texts.readings.${attributes.vision ? "vision" : "layer"}`)}${attributes.source ? ` (${attributes.source})` : ""}` },
                    { key: "lines", label: t("backoffice.texts.lines"), children: attributes.lineCount === null ? "–" : format.number(attributes.lineCount) },
                    { key: "articles", label: t("backoffice.texts.articles"), children: attributes.articles === null ? "–" : format.number(attributes.articles) },
                    { key: "images", label: t("backoffice.texts.imagePages"), children: attributes.imagePages === null ? "–" : format.number(attributes.imagePages) },
                ]}
            />
            {(act || rule.data) && (
                <div className="max-w-full overflow-x-auto">
                    <Segmented
                        value={view}
                        onChange={(value) => setSearchParameters(value === "text" ? {} : { view: value })}
                        options={[
                            { value: "text", label: t("act.text") },
                            ...(act ? [{ value: "akn", label: t("act.akomaNtoso") }] : []),
                            ...(rule.data ? [{ value: "rules", label: t("backoffice.rules.view") }] : []),
                        ]}
                    />
                </div>
            )}
            {pdf && attributes.pdfStart !== null ? (
                <Split
                    title={t("backoffice.issue.issueNumber", { number })}
                    source={
                        <iframe
                            key={`${pdf}#${attributes.pdfStart}`}
                            src={`${pdf}#page=${attributes.pdfStart}`}
                            title={t("backoffice.issue.issueNumber", { number })}
                            className="w-full h-full border border-[var(--line)]"
                        />
                    }
                >
                    {content}
                </Split>
            ) : (
                <div className="flex flex-col gap-4 min-w-0">
                    <Alert type="info" showIcon message={t("backoffice.texts.noPages")} />
                    {content}
                </div>
            )}
        </div>
    );
}
