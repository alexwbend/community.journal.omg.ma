// The benchmark's page: the harness's registered tasks, every run on disk, and one
// run opened into its metrics, item results, failures, report and config - the
// answer to "what did the benchmark measure, what failed, and where". The bench's
// own vocabulary stays English (like bench/run.ts output); only the menu label is
// translated.
import { useQuery } from "@tanstack/react-query"
import { Alert, Button, Card, Collapse, Descriptions, Drawer, Empty, Flex, Space, Spin, Table, Tabs, Tag, Typography } from "antd"
import type { TableProps } from "antd"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { API } from "../../../services/api"
import type { Report } from "../pipeline/report"

interface Manifest {
    id: string
    title: string
    version: string
    licence: string
    languages: string[]
    kind: string
    slices: string[]
    scorer: string
    source: { kind: string; id: string }
    contamination: "checked" | "unknown" | "exposed"
    paper?: string
}

interface Summary {
    task: string
    model: string
    scorer: string
    metrics: Record<string, number>
}

interface Metrics {
    runId: string
    suite: string
    models: string[]
    at: string
    items?: number
    callsThisPass: number
    failedThisPass: number
    tasks: Summary[]
}

interface Run {
    id: string
    status: "complete" | "running"
    suite: string
    models: string[]
    at: string | null
    tasks: Summary[]
}

interface Progress {
    predicted: number
    scored: number
    correct: number
    failed: number
    tasks: { task: string; model: string; predicted: number; scored: number; correct: number; failed: number }[]
    // Absent on runs written before the harness recorded diagnostics.
    tools?: { tool: string; count: number }[]
    rules?: number
    tokens?: { input: number; output: number }
    latency?: { mean: number; max: number } | null
}

interface Failure {
    task: string
    model: string
    message: string
    count: number
    items: string[]
}

interface RunDetail {
    id: string
    status: "complete" | "running"
    config: { runId: string; config: { suite: string; models: string[]; tasks: { task: string; scorer: string; model: string; manifest: Manifest }[] } } | null
    metrics: Metrics | null
    report: string | null
    progress: Progress
    failures: Failure[]
}

interface ItemRow {
    key: string
    task: string
    model: string
    item: string
    at: string | null
    slices: Record<string, string>
    prompt: string | null
    tools: string[]
    meta: Record<string, unknown> | null
    raw: string | null
    usage: Record<string, number> | null
    ms: number | null
    selected: string[]
    correct: boolean
    error: string | null
}

interface Breakdown {
    items: number
    slices: { slice: string; values: { value: string; count: number }[] }[]
    options: { min: number; max: number; mean: number } | null
    multiAnswer: number
    missingAnswers: number
}

interface TaskDetail {
    task: Manifest
    breakdown: Breakdown | null
    error?: string
}

const fetchJson = async (path: string) => {
    const response = await fetch(`${API}${path}`)
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    return response.json()
}

const distinct = (values: string[]) => [...new Set(values)]
const metric = (value: number | undefined) => (value === undefined ? "–" : Number.isInteger(value) ? value : value.toFixed(3))

// The pipeline's alerts, here rather than an external channel: what the /pipeline report says
// needs a person - a source that stopped looking, a stage that stopped moving, a provider that
// stopped billing, batches stuck or failed, rows failed past their tries - as one list.
interface AlertItem {
    key: string
    severity: "error" | "warning"
    title: string
    detail: string
}

function pipelineAlerts(report: Report): AlertItem[] {
    const alerts: AlertItem[] = []
    const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never")
    if (report.source.stale)
        alerts.push({
            key: "source",
            severity: "error",
            title: "source intake is stale",
            detail: `sgg.gov.ma last looked at the listing ${when(report.source.last)} (${report.source.issues} issues stored).`,
        })
    for (const pause of report.pauses) {
        // A pause that has stood for a day is status, not news (the pipeline page keeps it):
        // alert only while it is fresh.
        if (Date.now() - new Date(pause.since).getTime() > 24 * 3_600_000) continue
        alerts.push({
            key: `pause-${pause.provider}`,
            severity: "warning",
            title: `${pause.provider} is not billing`,
            detail: `${pause.reason} (since ${when(pause.since)}, ${pause.probes} probes)`,
        })
    }
    for (const stage of Object.values(report.stages)) {
        if (stage.stale)
            alerts.push({
                key: `stale-${stage.id}`,
                severity: "error",
                title: `${stage.id} has stalled`,
                detail: `${stage.queue} queued, ${stage.held} held, nothing finished in its window (last ${when(stage.last)}).`,
            })
        for (const failure of stage.failures)
            alerts.push({
                key: `failure-${stage.id}-${failure.message ?? "?"}`,
                severity: "warning",
                title: `${stage.id}: ${failure.count} row(s) failed`,
                detail: failure.message ?? "no message",
            })
    }
    for (const batch of report.batches.stuck)
        alerts.push({
            key: `stuck-${batch.id}`,
            severity: "error",
            title: `batch ${batch.id} is stuck`,
            detail: `${batch.provider} ${batch.purpose}, ${batch.items} item(s), submitting since ${when(batch.createdAt)}.`,
        })
    for (const batch of report.batches.failed)
        alerts.push({
            key: `failed-${batch.id}`,
            severity: "error",
            title: `batch ${batch.id} failed`,
            detail: `${batch.provider} ${batch.purpose}, ${batch.items} item(s): ${batch.error ?? "no error"}`,
        })
    return alerts.sort((left, right) => (left.severity === right.severity ? 0 : left.severity === "error" ? -1 : 1))
}

const contamination = (value: Manifest["contamination"]) =>
    value === "checked" ? <Tag color="success">checked</Tag> : value === "exposed" ? <Tag color="error">exposed</Tag> : <Tag color="warning">unknown</Tag>

const taskColumns: NonNullable<TableProps<Manifest>["columns"]> = [
    { title: "task", dataIndex: "id", render: (id: string) => <span className="font-mono">{id}</span> },
    { title: "title", dataIndex: "title" },
    {
        title: "paper",
        dataIndex: "paper",
        render: (paper: string | undefined) =>
            paper ? (
                <a href={paper} target="_blank" rel="noreferrer">
                    paper
                </a>
            ) : (
                <Typography.Text type="secondary">–</Typography.Text>
            ),
    },
    { title: "kind", dataIndex: "kind", render: (kind: string) => <Tag>{kind}</Tag> },
    { title: "languages", dataIndex: "languages", render: (languages: string[]) => languages.map((language) => <Tag key={language}>{language}</Tag>) },
    { title: "scorer", dataIndex: "scorer", render: (scorer: string) => <span className="font-mono text-xs">{scorer}</span> },
    { title: "slices", dataIndex: "slices", render: (slices: string[]) => slices.map((slice) => <Tag key={slice}>{slice}</Tag>) },
    {
        title: "source",
        dataIndex: "source",
        render: (source: Manifest["source"]) => (
            <span className="font-mono text-xs">
                {source.kind}:{source.id}
            </span>
        ),
    },
    { title: "contamination", dataIndex: "contamination", render: contamination },
    { title: "licence", dataIndex: "licence", responsive: ["lg"] },
]

// The metrics a run's tasks share, in the published family's order first.
const METRIC_ORDER = ["n", "acc", "f1_like_1", "f1_like_2", "pmpa_1", "pmpa_0_5", "ece_opt", "recall", "mrr", "ndcg"]

export default function Bench() {
    const { t } = useTranslation()
    const [open, setOpen] = useState<string | null>(null)
    const [taskOpen, setTaskOpen] = useState<string | null>(null)

    const tasks = useQuery({ queryKey: ["bench", "tasks"], queryFn: () => fetchJson("/bench/tasks") as Promise<{ tasks: Manifest[] }> })
    const taskDetail = useQuery({
        queryKey: ["bench", "task", taskOpen],
        queryFn: () => fetchJson(`/bench/tasks/${taskOpen}`) as Promise<TaskDetail>,
        enabled: taskOpen !== null,
    })
    // The list refreshes itself: a run in progress is "running" until its metrics land.
    const runs = useQuery({ queryKey: ["bench", "runs"], queryFn: () => fetchJson("/bench/runs") as Promise<{ runs: Run[] }>, refetchInterval: 30_000 })
    // While a run is in progress the drawer refreshes itself: predictions, scores and
    // diagnostics stream to disk, so the page follows the run instead of a snapshot.
    const detail = useQuery({
        queryKey: ["bench", "run", open],
        queryFn: () => fetchJson(`/bench/runs/${open}`) as Promise<RunDetail>,
        enabled: open !== null,
        refetchInterval: (query) => (query.state.data?.status === "running" ? 15_000 : false),
    })
    const items = useQuery({
        queryKey: ["bench", "items", open],
        queryFn: () => fetchJson(`/bench/runs/${open}/items`) as Promise<{ items: ItemRow[] }>,
        enabled: open !== null,
        refetchInterval: detail.data?.status === "running" ? 15_000 : false,
    })
    // The pipeline's alerts ride the same tracker: the api's own report, refreshed.
    const pipeline = useQuery({ queryKey: ["pipeline", "alerts"], queryFn: () => fetchJson("/pipeline") as Promise<Report>, refetchInterval: 60_000 })
    const alerts = pipeline.data ? pipelineAlerts(pipeline.data) : []

    const taskColumnsWithActions: TableProps<Manifest>["columns"] = [
        ...taskColumns,
        {
            title: "",
            key: "open",
            render: (_: unknown, task: Manifest) => <a onClick={() => setTaskOpen(task.id)}>details</a>,
        },
    ]

    const runColumns: TableProps<Run>["columns"] = [
        {
            title: "run",
            dataIndex: "id",
            render: (id: string) => (
                <a onClick={() => setOpen(id)} className="font-mono">
                    {id}
                </a>
            ),
        },
        {
            title: "status",
            dataIndex: "status",
            render: (status: Run["status"]) => (status === "complete" ? <Tag color="success">complete</Tag> : <Tag color="processing">running</Tag>),
        },
        { title: "suite", dataIndex: "suite" },
        { title: "models", dataIndex: "models", render: (models: string[]) => models.map((model) => <Tag key={model}>{model}</Tag>) },
        { title: "task/model groups", dataIndex: "tasks", render: (groups: Summary[]) => groups.length },
        { title: "when", dataIndex: "at", render: (at: string | null) => (at ? new Date(at).toLocaleString() : "–") },
    ]

    const taskData = taskDetail.data
    const sliceRows =
        taskData?.breakdown?.slices.flatMap((slice) => slice.values.map((entry) => ({ key: `${slice.slice}\t${entry.value}`, slice: slice.slice, value: entry.value, count: entry.count }))) ?? []

    const rows = items.data?.items ?? []
    // Every tool any item reached (search, evaluate_case...): the filter is built
    // from the run itself, so a new adapter's tools appear without a code change.
    const tools = distinct(rows.flatMap((row) => row.tools))
    const itemColumns: TableProps<ItemRow>["columns"] = [
        { title: "task", dataIndex: "task", filters: distinct(rows.map((row) => row.task)).map((value) => ({ text: value, value })), onFilter: (value, row) => row.task === value },
        { title: "model", dataIndex: "model", filters: distinct(rows.map((row) => row.model)).map((value) => ({ text: value, value })), onFilter: (value, row) => row.model === value },
        { title: "item", dataIndex: "item", render: (item: string) => <span className="font-mono text-xs">{item}</span> },
        {
            title: "slices",
            dataIndex: "slices",
            render: (slices: Record<string, string>) => Object.entries(slices).map(([name, value]) => <Tag key={name}>{`${name}=${value}`}</Tag>),
        },
        {
            title: "tools",
            dataIndex: "tools",
            filters: tools.map((tool) => ({ text: tool, value: tool })),
            onFilter: (value, row) => row.tools.includes(String(value)),
            render: (reached: string[]) =>
                reached.length ? reached.map((tool) => <Tag key={tool}>{tool}</Tag>) : <Typography.Text type="secondary">–</Typography.Text>,
        },
        {
            title: "rules engine",
            key: "rules",
            filters: [
                { text: "reached", value: "yes" },
                { text: "not reached", value: "no" },
            ],
            onFilter: (value, row) => (row.meta?.rules === true ? "yes" : "no") === value,
            render: (_: unknown, row: ItemRow) =>
                row.meta?.rules === true ? <Tag color="success">reached</Tag> : <Tag>not reached</Tag>,
        },
        {
            title: "tokens (in/out)",
            key: "tokens",
            render: (_: unknown, row: ItemRow) =>
                row.usage ? (
                    <span className="font-mono text-xs">
                        {row.usage.inputTokens ?? "–"}/{row.usage.outputTokens ?? "–"}
                    </span>
                ) : (
                    <Typography.Text type="secondary">–</Typography.Text>
                ),
        },
        {
            title: "latency",
            dataIndex: "ms",
            render: (ms: number | null) => <span className="font-mono text-xs">{ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`}</span>,
        },
        {
            title: "selected",
            dataIndex: "selected",
            render: (selected: string[]) =>
                selected.length ? selected.map((option) => <Tag key={option}>{option}</Tag>) : <Typography.Text type="secondary">–</Typography.Text>,
        },
        {
            title: "outcome",
            key: "outcome",
            filters: [
                { text: "correct", value: "correct" },
                { text: "wrong", value: "wrong" },
                { text: "failed", value: "failed" },
            ],
            onFilter: (value, row) => (row.error ? "failed" : row.correct ? "correct" : "wrong") === value,
            render: (_: unknown, row: ItemRow) =>
                row.error ? <Tag color="error">failed</Tag> : row.correct ? <Tag color="success">correct</Tag> : <Tag color="warning">wrong</Tag>,
        },
        {
            title: "error",
            dataIndex: "error",
            render: (error: string | null) => (error ? <Typography.Text type="danger" className="text-xs">{error}</Typography.Text> : null),
        },
    ]

    // The whole record of one item, opened under its row: what was asked, what came
    // back, and what the system under test did - the evaluation's raw material.
    const itemDetail = (row: ItemRow) => (
        <Flex vertical gap={12}>
            <Descriptions
                size="small"
                column={2}
                items={[
                    { key: "at", label: "at", children: row.at ? new Date(row.at).toLocaleString() : "–" },
                    { key: "ms", label: "latency", children: row.ms === null ? "–" : `${(row.ms / 1000).toFixed(1)} s` },
                    {
                        key: "usage",
                        label: "tokens (in / out)",
                        children: row.usage ? `${row.usage.inputTokens ?? "–"} / ${row.usage.outputTokens ?? "–"}` : "–",
                    },
                    {
                        key: "tools",
                        label: "tools reached",
                        children: row.tools.length ? row.tools.map((tool) => <Tag key={tool}>{tool}</Tag>) : "–",
                    },
                ]}
            />
            <Card size="small" title="raw reply">
                <pre className="text-xs whitespace-pre-wrap">{row.raw ?? "–"}</pre>
            </Card>
            <Card size="small" title="meta (what the pipeline did)">
                <pre className="text-xs whitespace-pre-wrap">{row.meta ? JSON.stringify(row.meta, null, 2) : "–"}</pre>
            </Card>
            <Collapse
                size="small"
                items={[
                    {
                        key: "prompt",
                        label: "prompt",
                        children: <pre className="text-xs whitespace-pre-wrap">{row.prompt ?? "–"}</pre>,
                    },
                ]}
            />
        </Flex>
    )

    const failureColumns: TableProps<Failure>["columns"] = [
        { title: "task", dataIndex: "task" },
        { title: "model", dataIndex: "model" },
        { title: "count", dataIndex: "count", render: (count: number) => <span className="font-mono">{count}</span> },
        { title: "message", dataIndex: "message", render: (message: string) => <span className="text-xs">{message}</span> },
        {
            title: "items",
            dataIndex: "items",
            render: (examples: string[]) => (
                <span className="flex flex-wrap gap-x-2">
                    {examples.map((item) => (
                        <span key={item} className="font-mono text-xs">
                            {item}
                        </span>
                    ))}
                </span>
            ),
        },
    ]

    const progressColumns: TableProps<Progress["tasks"][number]>["columns"] = [
        { title: "task", dataIndex: "task" },
        { title: "model", dataIndex: "model" },
        { title: "predicted", dataIndex: "predicted", render: (value: number) => <span className="font-mono">{value}</span> },
        { title: "scored", dataIndex: "scored", render: (value: number) => <span className="font-mono">{value}</span> },
        { title: "correct", dataIndex: "correct", render: (value: number) => <span className="font-mono">{value}</span> },
        { title: "failed", dataIndex: "failed", render: (value: number) => <span className="font-mono">{value}</span> },
    ]

    const summaries = detail.data?.metrics?.tasks ?? []
    const metricKeys = distinct(summaries.flatMap((summary) => Object.keys(summary.metrics)))
    const ordered = [...METRIC_ORDER.filter((key) => metricKeys.includes(key)), ...metricKeys.filter((key) => !METRIC_ORDER.includes(key))]
    const metricColumns: TableProps<Summary>["columns"] = [
        { title: "task", dataIndex: "task" },
        { title: "model", dataIndex: "model" },
        { title: "scorer", dataIndex: "scorer", render: (scorer: string) => <span className="font-mono text-xs">{scorer}</span> },
        ...ordered.map((key) => ({
            title: key,
            key,
            render: (_: unknown, summary: Summary) => <span className="font-mono">{metric(summary.metrics[key])}</span>,
        })),
    ]

    const config = detail.data?.config?.config
    const configColumns: TableProps<RunDetail["config"] extends null ? never : NonNullable<RunDetail["config"]>["config"]["tasks"][number]>["columns"] = [
        { title: "task", dataIndex: "task", render: (task: string) => <span className="font-mono text-xs">{task}</span> },
        { title: "model", dataIndex: "model" },
        { title: "scorer", dataIndex: "scorer" },
        { title: "kind", render: (_: unknown, entry) => <Tag>{entry.manifest.kind}</Tag> },
        { title: "languages", render: (_: unknown, entry) => entry.manifest.languages.map((language) => <Tag key={language}>{language}</Tag>) },
        { title: "source", render: (_: unknown, entry) => <span className="font-mono text-xs">{`${entry.manifest.source.kind}:${entry.manifest.source.id}`}</span> },
        { title: "contamination", render: (_: unknown, entry) => contamination(entry.manifest.contamination) },
    ]

    return (
        <Flex vertical gap={16}>
            <Flex justify="space-between" align="center">
                <Typography.Title level={3} className="!mb-0">
                    {t("backoffice.menu.bench")}
                </Typography.Title>
                <Button onClick={() => runs.refetch()} loading={runs.isFetching}>
                    refresh
                </Button>
            </Flex>

            <Card
                title={`Alerts${pipeline.data ? ` (${alerts.length})` : ""}`}
                extra={<Typography.Text type="secondary">the pipeline report - no external channel</Typography.Text>}
            >
                {pipeline.isLoading ? (
                    <Spin />
                ) : pipeline.isError ? (
                    <Alert type="error" showIcon message="Failed to load the pipeline report" description={(pipeline.error as Error).message} />
                ) : alerts.length ? (
                    <Flex vertical gap={8}>
                        {alerts.map((alert) => (
                            <Alert key={alert.key} type={alert.severity} showIcon message={alert.title} description={alert.detail} />
                        ))}
                    </Flex>
                ) : (
                    <Empty description="No pipeline alerts" />
                )}
            </Card>

            <Card title="Tasks" extra={<Typography.Text type="secondary">the harness's registered subbenchmarks</Typography.Text>}>
                {tasks.isLoading ? (
                    <Spin />
                ) : !tasks.data?.tasks.length ? (
                    <Empty />
                ) : (
                    <Table<Manifest> rowKey="id" size="small" pagination={false} dataSource={tasks.data.tasks} columns={taskColumnsWithActions} scroll={{ x: 900 }} />
                )}
            </Card>

            <Card title="Runs" extra={<Typography.Text type="secondary">bench/runs - one immutable directory per config</Typography.Text>}>
                {runs.isLoading ? (
                    <Spin />
                ) : !runs.data?.runs.length ? (
                    <Empty
                        description={
                            <span>
                                No runs yet - <Typography.Text code>npm run bench</Typography.Text> (or the bench compose service) writes one under bench/runs.
                            </span>
                        }
                    />
                ) : (
                    <Table<Run> rowKey="id" dataSource={runs.data.runs} pagination={false} columns={runColumns} />
                )}
            </Card>

            <Drawer
                open={open !== null}
                onClose={() => setOpen(null)}
                size={900}
                title={
                    <Space wrap>
                        <span className="font-mono">{open}</span>
                        {detail.data && <Tag color={detail.data.status === "complete" ? "success" : "processing"}>{detail.data.status}</Tag>}
                        {detail.data && (
                            <Typography.Text type="secondary" className="text-xs">
                                {detail.data.progress.predicted} predicted · {detail.data.progress.scored} scored · {detail.data.progress.correct} correct ·{" "}
                                {detail.data.progress.failed} failed
                            </Typography.Text>
                        )}
                    </Space>
                }
            >
                {detail.isLoading ? (
                    <Spin />
                ) : detail.isError ? (
                    <Alert type="error" showIcon message="Failed to load the run" description={(detail.error as Error).message} />
                ) : detail.data ? (
                    <Tabs
                        items={[
                            {
                                key: "metrics",
                                label: "metrics",
                                children: detail.data.metrics ? (
                                    <Flex vertical gap={16}>
                                        <Table<Summary> rowKey={(row) => `${row.task}\t${row.model}`} dataSource={summaries} pagination={false} size="small" columns={metricColumns} />
                                        <Card size="small" title="progress (from the item files, cumulative over resumed passes)">
                                            <Table<Progress["tasks"][number]>
                                                rowKey={(row) => `${row.task}\t${row.model}`}
                                                dataSource={detail.data.progress.tasks}
                                                pagination={false}
                                                size="small"
                                                columns={progressColumns}
                                            />
                                        </Card>
                                        <Card size="small" title="diagnostics (from the item files)">
                                            <Descriptions
                                                size="small"
                                                column={2}
                                                items={[
                                                    {
                                                        key: "tools",
                                                        label: "tools reached",
                                                        children: detail.data.progress.tools?.length ? (
                                                            detail.data.progress.tools.map(({ tool, count }) => (
                                                                <Tag key={tool}>{`${tool} ×${count}`}</Tag>
                                                            ))
                                                        ) : (
                                                            <Typography.Text type="secondary">–</Typography.Text>
                                                        ),
                                                    },
                                                    {
                                                        key: "rules",
                                                        label: "items that reached the rules engine",
                                                        children: <span className="font-mono">{detail.data.progress.rules ?? 0}</span>,
                                                    },
                                                    {
                                                        key: "tokens",
                                                        label: "tokens (in / out)",
                                                        children: (
                                                            <span className="font-mono">
                                                                {detail.data.progress.tokens?.input ?? 0} / {detail.data.progress.tokens?.output ?? 0}
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        key: "latency",
                                                        label: "latency mean / max",
                                                        children: detail.data.progress.latency ? (
                                                            <span className="font-mono">
                                                                {(detail.data.progress.latency.mean / 1000).toFixed(1)} s / {(detail.data.progress.latency.max / 1000).toFixed(1)} s
                                                            </span>
                                                        ) : (
                                                            <Typography.Text type="secondary">–</Typography.Text>
                                                        ),
                                                    },
                                                ]}
                                            />
                                        </Card>
                                    </Flex>
                                ) : (
                                    <Alert
                                        type="info"
                                        showIcon
                                        message="Run in progress"
                                        description={`No metrics.json yet - ${detail.data.progress.predicted} predictions written so far. The page refreshes as the harness finishes a pass.`}
                                    />
                                ),
                            },
                            {
                                key: "items",
                                label: `items (${rows.length})`,
                                children: items.isLoading ? (
                                    <Spin />
                                ) : items.isError ? (
                                    <Alert type="error" showIcon message="Failed to load the items" description={(items.error as Error).message} />
                                ) : (
                                    <Table<ItemRow>
                                        rowKey="key"
                                        dataSource={rows}
                                        columns={itemColumns}
                                        size="small"
                                        pagination={{ pageSize: 20, showSizeChanger: true }}
                                        scroll={{ x: 1200 }}
                                        expandable={{ expandedRowRender: itemDetail }}
                                    />
                                ),
                            },
                            {
                                key: "failures",
                                label: `failures (${detail.data.failures.length})`,
                                children: detail.data.failures.length ? (
                                    <Table<Failure> rowKey={(row) => `${row.task}\t${row.model}\t${row.message}`} dataSource={detail.data.failures} columns={failureColumns} size="small" pagination={false} />
                                ) : (
                                    <Empty description="No failed items in this run" />
                                ),
                            },
                            {
                                key: "report",
                                label: "report",
                                children: detail.data.report ? (
                                    <Card>
                                        <Markdown remarkPlugins={[remarkGfm]}>{detail.data.report}</Markdown>
                                    </Card>
                                ) : (
                                    <Empty description="The report is written when a pass finishes" />
                                ),
                            },
                            {
                                key: "config",
                                label: "config",
                                children: config ? (
                                    <Flex vertical gap={16}>
                                        <Descriptions
                                            size="small"
                                            column={1}
                                            items={[
                                                { key: "run", label: "run", children: <span className="font-mono">{detail.data.config?.runId}</span> },
                                                { key: "suite", label: "suite", children: config.suite },
                                                { key: "models", label: "models", children: config.models.map((model) => <Tag key={model}>{model}</Tag>) },
                                            ]}
                                        />
                                        <Table
                                            rowKey={(entry) => `${entry.task}\t${entry.model}`}
                                            dataSource={config.tasks}
                                            size="small"
                                            pagination={false}
                                            columns={configColumns}
                                            scroll={{ x: 900 }}
                                        />
                                    </Flex>
                                ) : (
                                    <Empty description="No config.json on disk" />
                                ),
                            },
                        ]}
                    />
                ) : null}
            </Drawer>

            <Drawer
                open={taskOpen !== null}
                onClose={() => setTaskOpen(null)}
                size={900}
                title={
                    <Space wrap>
                        <span className="font-mono">{taskOpen}</span>
                        {taskData && <Tag>{taskData.task.kind}</Tag>}
                    </Space>
                }
            >
                {taskDetail.isLoading ? (
                    <Spin />
                ) : taskDetail.isError ? (
                    <Alert type="error" showIcon message="Failed to load the task" description={(taskDetail.error as Error).message} />
                ) : taskData ? (
                    <Flex vertical gap={16}>
                        <Descriptions
                            size="small"
                            column={1}
                            items={[
                                { key: "title", label: "title", children: taskData.task.title },
                                { key: "version", label: "version", children: taskData.task.version },
                                { key: "licence", label: "licence", children: taskData.task.licence },
                                { key: "kind", label: "kind", children: <Tag>{taskData.task.kind}</Tag> },
                                {
                                    key: "languages",
                                    label: "languages",
                                    children: taskData.task.languages.map((language) => <Tag key={language}>{language}</Tag>),
                                },
                                { key: "scorer", label: "scorer", children: <span className="font-mono text-xs">{taskData.task.scorer}</span> },
                                {
                                    key: "source",
                                    label: "source",
                                    children: <span className="font-mono text-xs">{`${taskData.task.source.kind}:${taskData.task.source.id}`}</span>,
                                },
                                { key: "contamination", label: "contamination", children: contamination(taskData.task.contamination) },
                                {
                                    key: "paper",
                                    label: "paper",
                                    children: taskData.task.paper ? (
                                        <a href={taskData.task.paper} target="_blank" rel="noreferrer">
                                            {taskData.task.paper}
                                        </a>
                                    ) : (
                                        <Typography.Text type="secondary">–</Typography.Text>
                                    ),
                                },
                            ]}
                        />
                        {taskData.breakdown ? (
                            <Flex vertical gap={16}>
                                <Descriptions
                                    size="small"
                                    column={2}
                                    items={[
                                        {
                                            key: "items",
                                            label: "items",
                                            children: <span className="font-mono">{taskData.breakdown.items}</span>,
                                        },
                                        {
                                            key: "options",
                                            label: "options (min / max / mean)",
                                            children: taskData.breakdown.options ? (
                                                <span className="font-mono">
                                                    {taskData.breakdown.options.min} / {taskData.breakdown.options.max} /{" "}
                                                    {taskData.breakdown.options.mean.toFixed(2)}
                                                </span>
                                            ) : (
                                                "–"
                                            ),
                                        },
                                        {
                                            key: "multiAnswer",
                                            label: "multi-answer",
                                            children: <span className="font-mono">{taskData.breakdown.multiAnswer}</span>,
                                        },
                                        {
                                            key: "missingAnswers",
                                            label: "missing answers",
                                            children: <span className="font-mono">{taskData.breakdown.missingAnswers}</span>,
                                        },
                                    ]}
                                />
                                <Table
                                    rowKey="key"
                                    size="small"
                                    pagination={false}
                                    dataSource={sliceRows}
                                    columns={[
                                        { title: "slice", dataIndex: "slice" },
                                        { title: "value", dataIndex: "value" },
                                        { title: "count", dataIndex: "count", render: (count: number) => <span className="font-mono">{count}</span> },
                                    ]}
                                />
                            </Flex>
                        ) : (
                            <Alert type="warning" showIcon message="Items unavailable" description={taskData.error ?? "The task's items could not be loaded."} />
                        )}
                    </Flex>
                ) : null}
            </Drawer>
        </Flex>
    )
}
