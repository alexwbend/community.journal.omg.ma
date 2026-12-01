import { Alert, Button, Descriptions, Space, Spin } from "antd";
import Center from "../../../../components/Center";
import { aknUrl, useAkn } from "./akn";

// The issue in Akoma Ntoso (services/akomantoso), transformed by the API when first shown.
export default function AkomaNtoso(properties: { language: string; number: string }) {
    const query = useAkn(properties.language, properties.number);

    if (query.isPending) {
        return (
            <Center>
                <Space>
                    <Spin />
                    transforming the issue…
                </Space>
            </Center>
        );
    }
    if (query.isError) return <Alert type="error" showIcon message={query.error.message} />;

    const { report, xml } = query.data;
    const located = report.texts.located;
    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
                <Descriptions
                    size="small"
                    column={3}
                    items={[
                        { key: "pages", label: "pages", children: report.pages },
                        { key: "index", label: "index", children: `${report.index.entries} entries on ${report.index.pages.length} pages` },
                        { key: "texts", label: "texts", children: `${report.texts.total} (${report.texts.paragraphs} paragraphs)` },
                        {
                            key: "located",
                            label: "located by",
                            children: `number ${located.number} · page ${located.page} · order ${located.order}`,
                        },
                        {
                            key: "time",
                            label: "time",
                            children: `${Object.values(report.durations).reduce((sum, value) => sum + value, 0)} ms`,
                        },
                    ]}
                />
                <Space>
                    <Button onClick={() => query.refetch()} loading={query.isFetching}>
                        transform again
                    </Button>
                    <Button type="primary" href={aknUrl(properties.language, properties.number, ".xml")} target="_blank" rel="noopener noreferrer">
                        xml
                    </Button>
                </Space>
            </div>
            {report.warnings.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    message={`${report.warnings.length} warnings`}
                    description={
                        <ul className="list-disc ps-4">
                            {report.warnings.map((warning, index) => (
                                <li key={index}>{warning}</li>
                            ))}
                        </ul>
                    }
                />
            )}
            <pre dir="auto" className="text-xs bg-neutral-50 p-4 overflow-auto h-[calc(100vh-18rem)]">
                {xml}
            </pre>
        </div>
    );
}
