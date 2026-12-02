// The pipeline's coverage at a glance (the tracker of /pipeline): every stage's queue, every
// count awaiting the next. Throwaway by intent — the endpoint hands leaf paths, this renders
// them as rows, auto-refreshing; no contract, no ceremony, honest numbers only. Retire with the
// endpoint when the corpus' dashboards grow a real design.
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Space, Table, Tag, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { API } from "../../../services/api";

type Coverage = Record<string, unknown>

function flatten(value: unknown, path: string, rows: { path: string; value: number }[]): void {
    if (typeof value === "number") rows.push({ path, value })
    else if (value && typeof value === "object")
        for (const [key, inner] of Object.entries(value)) flatten(inner, path ? `${path}.${key}` : key, rows)
}

export default function Pipeline() {
    const { t } = useTranslation();
    const query = useQuery({
        queryKey: ["pipeline", "coverage"],
        queryFn: async (): Promise<Coverage> => {
            const response = await fetch(new URL("/pipeline", API))
            if (!response.ok) throw new Error(`Failed to load the coverage: ${response.status}`)
            return response.json()
        },
        refetchInterval: 30_000,
    })

    const rows: { path: string; value: number }[] = []
    if (query.data) flatten(query.data, "", rows)

    return (
        <div className="h-full flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <h1 className="text-xl">{t("backoffice.pipeline.heading")}</h1>
                    <Typography.Text type="secondary">{t("backoffice.pipeline.note")}</Typography.Text>
                </div>
                <Space>
                    {/* The orchestrator itself: Dagu's UI, proxied by this application's api at the same
                        pathname on its own origin, behind Dagu's own credentials prompt. Same path as
                        this page, different origin — the API one. */}
                    <Button href={`${API}/backoffice/pipeline`} target="_blank">
                        {t("backoffice.pipeline.orchestrator")}
                    </Button>
                    <Button onClick={() => query.refetch()} loading={query.isFetching}>
                        {t("backoffice.pipeline.refresh")}
                    </Button>
                </Space>
            </div>
            {query.isError && <Alert type="error" showIcon message={(query.error as Error).message} />}
            <Table<{ path: string; value: number }>
                rowKey="path"
                size="small"
                pagination={false}
                loading={query.isPending}
                dataSource={rows}
                columns={[
                    {
                        title: t("backoffice.pipeline.path"),
                        render: (_, { path }) => (
                            <Space>
                                <Typography.Text type="secondary" className="font-mono text-xs">
                                    {path.replace(/\.[^.]+$/, "")}
                                </Typography.Text>
                                <Tag color={/awaiting|error|pending|review|needs/.test(path) ? "gold" : "default"}>{path.match(/[^.]+$/)?.[0]}</Tag>
                            </Space>
                        ),
                    },
                    {
                        align: "end",
                        title: t("backoffice.pipeline.count"),
                        render: (_, { value }) => <span className="font-mono">{value.toLocaleString()}</span>,
                    },
                ]}
            />
        </div>
    )
}
