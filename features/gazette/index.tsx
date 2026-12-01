import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Table } from "antd";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

interface Issue {
    sourceId: number;
    number: string;
    date: string;
    url: string;
}

interface Page {
    items: Issue[];
    total: number;
    page: number;
    size: number;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

// Bulletin officiel issues, synced from sgg.gov.ma by the API (services/sgg.gov.ma).
export default function Gazette() {
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const search = parameters.get("search") ?? "";
    const [draft, setDraft] = useState(search);

    const query = useQuery({
        queryKey: ["issues", page, size, search],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/issue", "http://localhost:3001");
            url.search = new URLSearchParams({ page: String(page), size: String(size), search }).toString();
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Failed to load issues: ${response.status}`);
            return response.json();
        },
        placeholderData: keepPreviousData,
    });

    function update(next: { page?: number; size?: number; search?: string }) {
        const merged = { page, size, search, ...next };
        const result = new URLSearchParams();
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.search) result.set("search", merged.search);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-8">
            <div className="flex items-center justify-between gap-4">
                <h1 className="text-xl">gazette</h1>
                <Input.Search
                    className="max-w-xs"
                    placeholder="issue number"
                    allowClear
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onSearch={(value) => update({ search: value.trim(), page: 1 })}
                />
            </div>
            <Table<Issue>
                rowKey="number"
                loading={query.isFetching}
                dataSource={query.data?.items}
                locale={query.isError ? { emptyText: (query.error as Error).message } : undefined}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: query.data?.total,
                    showSizeChanger: true,
                    showTotal: (total) => `${total} issues`,
                    onChange: (nextPage, nextSize) =>
                        update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                }}
                columns={[
                    {
                        title: "number",
                        dataIndex: "number",
                        width: 140,
                        render: (value: string) => <Link to={`/gazette/${encodeURIComponent(value)}`}>{value}</Link>,
                    },
                    {
                        title: "date",
                        dataIndex: "date",
                        render: (value: string) => dateFormat.format(new Date(value)),
                    },
                    {
                        title: "pdf",
                        dataIndex: "url",
                        width: 100,
                        render: (value: string) => (
                            <a href={value} target="_blank" rel="noopener noreferrer">
                                open
                            </a>
                        ),
                    },
                ]}
            />
        </div>
    );
}
