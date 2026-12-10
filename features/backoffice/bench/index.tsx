// The benchmark's page: every run on disk, its metrics, and the markdown report the
// pipeline wrote. The bench's own vocabulary stays English (like bench/run.ts output);
// only the menu label is translated.
import { useQuery } from "@tanstack/react-query"
import { Card, Drawer, Empty, Flex, Spin, Table, Tag, Typography } from "antd"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { API } from "../../../services/api"

interface Summary {
    task: string
    model: string
    scorer: string
    metrics: Record<string, number>
}

interface Run {
    id: string
    suite: string
    models: string[]
    at: string
    tasks: Summary[]
}

const fetchJson = async (path: string) => {
    const response = await fetch(`${API}${path}`)
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    return response.json()
}

export default function Bench() {
    const { t } = useTranslation()
    const [open, setOpen] = useState<string | null>(null)
    const runs = useQuery({ queryKey: ["bench", "runs"], queryFn: () => fetchJson("/bench/runs") as Promise<{ runs: Run[] }> })
    const detail = useQuery({
        queryKey: ["bench", "run", open],
        queryFn: () => fetchJson(`/bench/runs/${open}`) as Promise<{ metrics: { tasks: Summary[] }; report: string }>,
        enabled: open !== null,
    })

    return (
        <Flex vertical gap={16}>
            <Typography.Title level={3}>{t("backoffice.menu.bench")}</Typography.Title>
            <Card>
                {runs.isLoading ? (
                    <Spin />
                ) : !runs.data?.runs.length ? (
                    <Empty />
                ) : (
                    <Table<Run>
                        rowKey="id"
                        dataSource={runs.data.runs}
                        pagination={false}
                        columns={[
                            {
                                title: "run",
                                dataIndex: "id",
                                render: (id: string) => (
                                    <a onClick={() => setOpen(id)} className="font-mono">
                                        {id}
                                    </a>
                                ),
                            },
                            { title: "suite", dataIndex: "suite" },
                            {
                                title: "models",
                                dataIndex: "models",
                                render: (models: string[]) => models.map((model) => <Tag key={model}>{model}</Tag>),
                            },
                            { title: "task/model groups", dataIndex: "tasks", render: (tasks: Summary[]) => tasks.length },
                            { title: "when", dataIndex: "at", render: (at: string) => new Date(at).toLocaleString() },
                        ]}
                    />
                )}
            </Card>
            <Drawer open={open !== null} onClose={() => setOpen(null)} size={720} title={<span className="font-mono">{open}</span>}>
                {detail.isLoading ? (
                    <Spin />
                ) : detail.data ? (
                    <Flex vertical gap={16}>
                        <Table<Summary>
                            rowKey={(row) => `${row.task}\t${row.model}`}
                            dataSource={detail.data.metrics.tasks}
                            pagination={false}
                            size="small"
                            columns={[
                                { title: "task", dataIndex: "task" },
                                { title: "model", dataIndex: "model" },
                                { title: "acc", render: (_: unknown, row: Summary) => row.metrics.acc?.toFixed(3) ?? "-" },
                                { title: "f1(1)", render: (_: unknown, row: Summary) => row.metrics.f1_like_1?.toFixed(3) ?? "-" },
                                { title: "pmpa(1)", render: (_: unknown, row: Summary) => row.metrics.pmpa_1?.toFixed(3) ?? "-" },
                                { title: "n", render: (_: unknown, row: Summary) => row.metrics.n ?? "-" },
                            ]}
                        />
                        <Card>
                            <Markdown remarkPlugins={[remarkGfm]}>{detail.data.report}</Markdown>
                        </Card>
                    </Flex>
                ) : null}
            </Drawer>
        </Flex>
    )
}
