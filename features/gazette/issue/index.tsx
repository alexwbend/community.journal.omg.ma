import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Result, Space, Spin, Tabs, Tag } from "antd";
import { Link, useParams } from "react-router";
import Center from "../../../components/Center";
import AkomaNtoso from "./AkomaNtoso";
import Read from "./Read";

export interface Issue {
    sourceId: number;
    number: string;
    date: string;
    url: string;
    createdAt: string;
    seenAt: string;
    changedAt: string | null;
    archive: { url: string; stored: boolean };
}

const API = "http://localhost:3001";
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

async function request(path: string): Promise<Issue> {
    const response = await fetch(new URL(path, API));
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `Request failed: ${response.status}`);
    return body;
}

// A Bulletin officiel issue: its PDF (the R2 copy, or sgg.gov.ma until core archives it) and its readings.
export default function Issue() {
    const { language = "", number = "" } = useParams();
    const identifier = `${language}/${number}`;

    const query = useQuery({
        queryKey: ["issue", identifier],
        queryFn: () => request(`/issue/${encodeURIComponent(number)}?language=${encodeURIComponent(language)}`),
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
                title={`BO ${number} (${language})`}
                subTitle={query.error.message}
                extra={<Link to="/gazette">back to gazette</Link>}
            />
        );
    }

    const issue = query.data;
    const preview = issue.archive.stored ? issue.archive.url : issue.url;

    return (
        <div className="h-full flex flex-col gap-4">
            <header className="flex items-center justify-between gap-4">
                <div className="flex flex-col">
                    <Link to="/gazette" className="text-xs text-neutral-500">
                        gazette
                    </Link>
                    <h1 className="text-xl">
                        BO {issue.number} <Tag>{language === "fr" ? "français" : "العربية"}</Tag>{" "}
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
                        children: language !== "ar" ? (
                            <Alert type="info" showIcon message="The transform reads the Arabic edition only." />
                        ) : issue.archive.stored ? (
                            <Read number={issue.number} />
                        ) : (
                            <Alert type="info" showIcon message="Not archived yet: the transform reads the archived PDF, which core stores on its next pass." />
                        ),
                    },
                    {
                        key: "akn",
                        label: "akoma ntoso",
                        children: language !== "ar" ? (
                            <Alert type="info" showIcon message="The transform reads the Arabic edition only." />
                        ) : issue.archive.stored ? (
                            <AkomaNtoso number={issue.number} />
                        ) : (
                            <Alert type="info" showIcon message="Not archived yet: the transform reads the archived PDF, which core stores on its next pass." />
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
                                    { key: "id", label: "sgg.gov.ma id", children: issue.sourceId },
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
                                    { key: "seen", label: "last listed", children: timeFormat.format(new Date(issue.seenAt)) },
                                    ...(issue.changedAt
                                        ? [{ key: "changed", label: "changed on sgg.gov.ma", children: <Tag color="warning">{timeFormat.format(new Date(issue.changedAt))}</Tag> }]
                                        : []),
                                ]}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
}
