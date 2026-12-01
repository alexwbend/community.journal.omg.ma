import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Result, Space, Spin, Tabs, Tag, message as messages } from "antd";
import { Link, useParams } from "react-router";
import Center from "../../../components/Center";
import AkomaNtoso from "./AkomaNtoso";
import Read from "./Read";

export interface Issue {
    id: number;
    number: string;
    date: string;
    url: string;
    createdAt: string;
    updatedAt: string;
    archive: { url: string; stored: boolean };
}

const API = "http://localhost:3001";
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

async function request(path: string, init?: RequestInit): Promise<Issue> {
    const response = await fetch(new URL(path, API), init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `Request failed: ${response.status}`);
    return body;
}

// A Bulletin officiel issue: its PDF (the R2 copy, or sgg.gov.ma until it is archived) and operations on it.
export default function Issue() {
    const { identifier = "" } = useParams();
    const client = useQueryClient();
    const [message, messageHolder] = messages.useMessage();

    const query = useQuery({
        queryKey: ["issue", identifier],
        queryFn: () => request(`/issue/${encodeURIComponent(identifier)}`),
    });

    const archive = useMutation({
        mutationFn: () => request(`/issue/${encodeURIComponent(identifier)}/archive`, { method: "POST" }),
        onSuccess: (issue) => {
            client.setQueryData(["issue", identifier], issue);
            message.success(`BO ${issue.number} archived`);
        },
        onError: (error) => message.error(error.message),
    });

    if (query.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }

    if (query.isError) {
        return (
            <Result
                status="404"
                title={`BO ${identifier}`}
                subTitle={query.error.message}
                extra={<Link to="/gazette">back to gazette</Link>}
            />
        );
    }

    const issue = query.data;
    const preview = issue.archive.stored ? issue.archive.url : issue.url;

    return (
        <div className="h-full flex flex-col gap-4">
            {messageHolder}
            <header className="flex items-center justify-between gap-4">
                <div className="flex flex-col">
                    <Link to="/gazette" className="text-xs text-neutral-500">
                        gazette
                    </Link>
                    <h1 className="text-xl">
                        BO {issue.number}{" "}
                        <span className="text-neutral-500 text-base">{dateFormat.format(new Date(issue.date))}</span>
                    </h1>
                </div>
                <Space>
                    <Button href={issue.url} target="_blank" rel="noopener noreferrer">
                        sgg.gov.ma
                    </Button>
                    <Button
                        href={issue.archive.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        disabled={!issue.archive.stored}
                    >
                        archived copy
                    </Button>
                    <Button type="primary" loading={archive.isPending} onClick={() => archive.mutate()}>
                        {issue.archive.stored ? "archive again" : "archive"}
                    </Button>
                </Space>
            </header>
            <Tabs
                items={[
                    {
                        key: "preview",
                        label: "preview",
                        children: (
                            <div className="flex flex-col gap-2 h-[calc(100vh-10rem)]">
                                {!issue.archive.stored && (
                                    <Alert
                                        type="warning"
                                        showIcon
                                        message="Not archived yet: showing the PDF on sgg.gov.ma."
                                    />
                                )}
                                <iframe
                                    key={preview}
                                    src={preview}
                                    title={`BO ${issue.number}`}
                                    className="w-full grow border-none"
                                />
                            </div>
                        ),
                    },
                    {
                        key: "read",
                        label: "read",
                        children: issue.archive.stored ? (
                            <Read number={issue.number} />
                        ) : (
                            <Alert type="info" showIcon message="Archive the issue first: the transform reads the archived PDF." />
                        ),
                    },
                    {
                        key: "akn",
                        label: "akoma ntoso",
                        children: issue.archive.stored ? (
                            <AkomaNtoso number={issue.number} />
                        ) : (
                            <Alert type="info" showIcon message="Archive the issue first: the transform reads the archived PDF." />
                        ),
                    },
                    {
                        key: "details",
                        label: "details",
                        children: (
                            <Descriptions
                                bordered
                                column={1}
                                items={[
                                    { key: "number", label: "number", children: issue.number },
                                    { key: "date", label: "date", children: dateFormat.format(new Date(issue.date)) },
                                    { key: "id", label: "sgg.gov.ma id", children: issue.id },
                                    {
                                        key: "source",
                                        label: "source",
                                        children: (
                                            <a href={issue.url} target="_blank" rel="noopener noreferrer">
                                                {issue.url}
                                            </a>
                                        ),
                                    },
                                    {
                                        key: "archive",
                                        label: "archive",
                                        children: issue.archive.stored ? (
                                            <a href={issue.archive.url} target="_blank" rel="noopener noreferrer">
                                                {issue.archive.url}
                                            </a>
                                        ) : (
                                            <Tag color="warning">not archived</Tag>
                                        ),
                                    },
                                    { key: "created", label: "first synced", children: timeFormat.format(new Date(issue.createdAt)) },
                                    { key: "updated", label: "last synced", children: timeFormat.format(new Date(issue.updatedAt)) },
                                ]}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
}
