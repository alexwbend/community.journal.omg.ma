import { useQuery } from "@tanstack/react-query";
import { Button, Segmented, Space, Spin, Tag } from "antd";
import Unavailable from "../../components/Unavailable";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router";
import Act from "../../components/Act";
import Center from "../../components/Center";
import { API } from "../../services/api";
import { useFormat } from "../../services/i18n/format";
import { useTypeName } from "./Entries";
import { get, issuePath, pdf, type Issue, type Text as Resource } from "./api";

// A line that only marks where a printed page begins ("[page 1246]").
const PAGE = /^\[page\s+(\S+)\]$/;

// A text of the Bulletin officiel, to read: in its edition's language and direction, whatever the interface's.
export default function Text() {
    const { t } = useTranslation();
    const format = useFormat();
    const typeName = useTypeName();
    const { language = "", number = "", position = "" } = useParams();
    const suffix = `${encodeURIComponent(language)}/${encodeURIComponent(number)}`;
    // The act view lives in the URL (`?view=akn`), so a view is a shareable address — the
    // fragment rides it, and any eId anchor the document carries (#art_3) lands where it names.
    const [searchParameters, setSearchParameters] = useSearchParams();

    const text = useQuery({
        queryKey: ["explorer", "text", language, number, position],
        queryFn: () => get<{ data: Resource }>(`/texts/${suffix}/${encodeURIComponent(position)}`),
        retry: false,
    });
    const issue = useQuery({
        queryKey: ["explorer", "issue", language, number],
        queryFn: () => get<{ data: Issue }>(`/issues/${suffix}`),
    });

    if (text.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }
    if (text.isError) {
        return (
            <Unavailable
                label="404"
                title={t("explorer.textNotAvailable")}
                extra={<Link to={issuePath(language, number)}>{t("explorer.issueNumber", { number })}</Link>}
            />
        );
    }

    const { attributes, links } = text.data.data;
    const source = issue.data ? pdf(issue.data.data) : undefined;
    const act = text.data.data.relationships?.akn ?? null;
    const view = act && searchParameters.get("view") === "akn" ? "akn" : "text";

    return (
        <article className="max-w-5xl mx-auto flex flex-col gap-6 min-w-0">
            <header className="flex flex-col gap-3">
                <div className="text-sm text-[var(--muted)] flex flex-wrap gap-2">
                    <Link to="/explorer">{t("explorer.heading")}</Link>
                    <span>/</span>
                    <Link to={issuePath(language, number)}>{t("explorer.issueNumber", { number })}</Link>
                    {issue.data && <span>· {format.day(issue.data.data.attributes.date)}</span>}
                </div>
                <h1 className="m-0 text-2xl font-semibold leading-10" dir="auto">
                    {attributes.title ?? t("explorer.untitled")}
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-[var(--muted)]">
                    {attributes.type && <Tag className="me-0">{typeName(attributes.type)}</Tag>}
                    {attributes.textNumber && <span dir="ltr">{attributes.textNumber}</span>}
                    {attributes.date && <span>{format.day(attributes.date)}</span>}
                </div>
                <Space wrap>
                    {source && (
                        <Button href={attributes.pdfStart ? `${source}#page=${attributes.pdfStart}` : source} target="_blank" rel="noopener noreferrer">
                            {t("explorer.pdf")}
                        </Button>
                    )}
                    <Button href={new URL(links.body, API).toString()} target="_blank" rel="noopener noreferrer">
                        {t("explorer.plainText")}
                    </Button>
                </Space>
            </header>
            {act && (
                <Segmented
                    className="self-start max-w-full overflow-x-auto"
                    value={view}
                    onChange={(value) => setSearchParameters(value === "akn" ? { view: "akn" } : {})}
                    options={[
                        { value: "text", label: t("act.text") },
                        { value: "akn", label: t("act.akomaNtoso") },
                    ]}
                />
            )}
            {view === "akn" && act ? (
                <div className="border-t border-[var(--line)] pt-6 min-w-0">
                    <Act language={language} number={number} position={position} meta={act.meta} />
                </div>
            ) : (
            <div dir={language === "ar" ? "rtl" : "ltr"} lang={language} className="law mx-auto w-full border-t border-[var(--line)] pt-6">
                {attributes.lines.map((line, index) => {
                    const page = line.match(PAGE);
                    return page ? (
                        <div key={index} className="my-4 text-center text-xs text-[var(--muted)]" dir="ltr">
                            — {page[1]} —
                        </div>
                    ) : (
                        <div key={index}>{line || " "}</div>
                    );
                })}
            </div>
            )}
        </article>
    );
}
