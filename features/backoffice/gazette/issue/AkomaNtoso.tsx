import { Alert, Button, Descriptions, Space, Spin, Tabs } from "antd";
import { useTranslation } from "react-i18next";
import { ActReader } from "../../../../components/Act";
import Center from "../../../../components/Center";
import { aknUrl, useAkn } from "./akn";

// The issue in Akoma Ntoso (services/akomantoso), transformed by the API when first shown.
export default function AkomaNtoso(properties: { language: string; number: string }) {
    const { t } = useTranslation();
    const query = useAkn(properties.language, properties.number);

    if (query.isPending) {
        return (
            <Center>
                <Space>
                    <Spin />
                    {t("backoffice.issue.transforming")}
                </Space>
            </Center>
        );
    }
    if (query.isError) return <Alert type="error" showIcon message={query.error.message} />;

    const { report, xml } = query.data;
    const located = report.texts.located;
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <Descriptions
                    size="small"
                    column={{ xs: 1, md: 3 }}
                    items={[
                        { key: "pages", label: t("backoffice.issue.report.pages"), children: report.pages },
                        { key: "index", label: t("backoffice.issue.report.index"), children: t("backoffice.issue.report.indexValue", { entries: report.index.entries, pages: report.index.pages.length }) },
                        { key: "texts", label: t("backoffice.issue.report.texts"), children: t("backoffice.issue.report.textsValue", { total: report.texts.total, paragraphs: report.texts.paragraphs }) },
                        {
                            key: "located",
                            label: t("backoffice.issue.report.located"),
                            children: t("backoffice.issue.report.locatedValue", { number: located.number, page: located.page, order: located.order }),
                        },
                        {
                            key: "time",
                            label: t("backoffice.issue.report.time"),
                            children: `${Object.values(report.durations).reduce((sum, value) => sum + value, 0)} ms`,
                        },
                    ]}
                />
                <Space wrap>
                    <Button onClick={() => query.refetch()} loading={query.isFetching}>
                        {t("backoffice.issue.transformAgain")}
                    </Button>
                    <Button type="primary" href={aknUrl(properties.language, properties.number, ".xml")} target="_blank" rel="noopener noreferrer">
                        {t("backoffice.issue.xmlButton")}
                    </Button>
                </Space>
            </div>
            {report.warnings.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    message={t("backoffice.issue.warnings", { count: report.warnings.length })}
                    description={
                        <ul className="list-disc ps-4">
                            {report.warnings.map((warning, index) => (
                                <li key={index}>{warning}</li>
                            ))}
                        </ul>
                    }
                />
            )}
            <Tabs
                items={[
                    {
                        key: "xml",
                        label: t("backoffice.issue.reader.xml"),
                        // Wrapped, on the page's own scroll: no line, no height crops it.
                        children: (
                            <pre dir="ltr" className="m-0 p-4 text-xs leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] bg-[var(--sunken)] border border-[var(--line)] rounded">
                                {xml}
                            </pre>
                        ),
                    },
                    {
                        key: "reader",
                        label: t("backoffice.issue.reader.rendered"),
                        children: <ActReader html={query.data.html} language={properties.language} />,
                    },
                ]}
            />
        </div>
    );
}
