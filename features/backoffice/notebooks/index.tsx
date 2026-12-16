// The notebooks: temporary labs and inspection surfaces of the backoffice - things
// worth seeing as they are, without a workflow around them. Today there is one: the
// Snap index cache (EntryCategory), the decision model's answers kept per distinct
// index-entry text, with how many entries reuse each row. English vocabulary, like the
// bench page; only the menu label is translated.
import { useQuery } from "@tanstack/react-query"
import { Card, Descriptions, Drawer, Flex, Input, Spin, Table, Tag, Typography } from "antd"
import type { TableProps } from "antd"
import { useState } from "react"
import { API } from "../../../services/api"

interface Cached {
    key: string
    title: string | null
    model: string
    version: number
    createdAt: string
    entries: number
}

interface CachedDetail {
    key: string
    title: string | null
    answers: unknown
    model: string
    version: number
    createdAt: string
    Entries: { language: string; number: string; position: number; type: string; title: string | null; date: string | null }[]
}

const fetchJson = async (path: string) => {
    const response = await fetch(`${API}${path}`)
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    return response.json()
}

export default function Notebooks() {
    const [page, setPage] = useState(1)
    const [size, setSize] = useState(50)
    const [q, setQ] = useState("")
    const [open, setOpen] = useState<string | null>(null)

    const list = useQuery({
        queryKey: ["notebooks", "snap-cache", page, size, q],
        queryFn: () =>
            fetchJson(
                `/notebooks/snap-cache?page[number]=${page}&page[size]=${size}${q ? `&filter[q]=${encodeURIComponent(q)}` : ""}`,
            ) as Promise<{ rows: Cached[]; page: { number: number; size: number; total: number } }>,
    })
    const detail = useQuery({
        queryKey: ["notebooks", "snap-cache", "one", open],
        queryFn: () => fetchJson(`/notebooks/snap-cache/${open}`) as Promise<CachedDetail>,
        enabled: open !== null,
    })

    const columns: TableProps<Cached>["columns"] = [
        { title: "key", dataIndex: "key", render: (key: string) => <span className="font-mono text-xs">{key.slice(0, 16)}…</span> },
        { title: "title", dataIndex: "title" },
        { title: "model", dataIndex: "model", render: (model: string) => <Tag>{model}</Tag> },
        { title: "version", dataIndex: "version", render: (version: number) => <span className="font-mono">{version}</span> },
        {
            title: "entries",
            dataIndex: "entries",
            sorter: (one: Cached, other: Cached) => one.entries - other.entries,
            render: (entries: number) => <span className="font-mono">{entries}</span>,
        },
        { title: "cached at", dataIndex: "createdAt", render: (at: string) => new Date(at).toLocaleString() },
    ]

    return (
        <Flex vertical gap={16}>
            <Typography.Title level={3} className="!mb-0">
                Notebooks
            </Typography.Title>
            <Typography.Text type="secondary">Temporary labs and inspection surfaces - read-only views, no workflow.</Typography.Text>

            <Card
                title="Snap index cache"
                extra={<Typography.Text type="secondary">one row per distinct index-entry text; the same text in many issues is decided once</Typography.Text>}
            >
                <Flex vertical gap={12}>
                    <Input.Search placeholder="title or key" allowClear onSearch={(value) => (setQ(value), setPage(1))} className="max-w-md" />
                    {list.isLoading ? (
                        <Spin />
                    ) : list.isError ? (
                        <Typography.Text type="danger">{(list.error as Error).message}</Typography.Text>
                    ) : (
                        <Table<Cached>
                            rowKey="key"
                            size="small"
                            dataSource={list.data?.rows ?? []}
                            columns={columns}
                            onRow={(row) => ({ onClick: () => setOpen(row.key), style: { cursor: "pointer" } })}
                            pagination={{
                                current: page,
                                pageSize: size,
                                total: list.data?.page.total ?? 0,
                                showSizeChanger: true,
                                showTotal: (total) => `${total} cached decisions`,
                                onChange: (next, nextSize) => (setPage(next), setSize(nextSize)),
                            }}
                        />
                    )}
                </Flex>
            </Card>

            <Drawer
                open={open !== null}
                onClose={() => setOpen(null)}
                size={800}
                title={
                    <Flex gap={8} align="center">
                        <span className="font-mono text-sm">{open?.slice(0, 20)}…</span>
                        {detail.data && <Tag>{detail.data.model}</Tag>}
                    </Flex>
                }
            >
                {detail.isLoading ? (
                    <Spin />
                ) : detail.data ? (
                    <Flex vertical gap={16}>
                        <Descriptions
                            size="small"
                            column={1}
                            items={[
                                { key: "key", label: "key", children: <span className="font-mono text-xs">{detail.data.key}</span> },
                                { key: "title", label: "title", children: detail.data.title ?? "–" },
                                { key: "model", label: "model", children: detail.data.model },
                                { key: "version", label: "version", children: detail.data.version },
                                { key: "at", label: "cached at", children: new Date(detail.data.createdAt).toLocaleString() },
                            ]}
                        />
                        <Card size="small" title="answers (as the decision model returned them)">
                            <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(detail.data.answers, null, 2)}</pre>
                        </Card>
                        <Card size="small" title={`entries reusing it (first ${detail.data.Entries.length})`}>
                            <Table
                                rowKey={(entry) => `${entry.language}/${entry.number}/${entry.position}`}
                                size="small"
                                pagination={false}
                                dataSource={detail.data.Entries}
                                columns={[
                                    {
                                        title: "text",
                                        key: "text",
                                        render: (_: unknown, entry) => (
                                            <span className="font-mono text-xs">
                                                {entry.language}/{entry.number}/{entry.position}
                                            </span>
                                        ),
                                    },
                                    { title: "type", dataIndex: "type" },
                                    { title: "title", dataIndex: "title" },
                                    {
                                        title: "date",
                                        dataIndex: "date",
                                        render: (date: string | null) => (date ? new Date(date).toLocaleDateString() : "–"),
                                    },
                                ]}
                            />
                        </Card>
                    </Flex>
                ) : null}
            </Drawer>
        </Flex>
    )
}
