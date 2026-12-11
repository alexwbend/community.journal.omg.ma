// Steering: an operator's priority over the pipeline's queues, from the backoffice. The filters
// name a chunk of the corpus space - a date range, an edition, the index's source, and the index
// entries' section, type, issuer, significance and subject areas (SubQ Snap's classification,
// core/enrichers/categorize.ts) - the preview says what they target, and applying writes
// Issue.priority (the issue-level queues) or Text.priority (akn, rules) on it. The api side is
// resources/steering.ts; the enrichers order by these first (core/enrichers).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Alert,
    Button,
    Card,
    DatePicker,
    Empty,
    InputNumber,
    Popconfirm,
    Radio,
    Select,
    Slider,
    Space,
    Statistic,
    Table,
    Tag,
    message,
} from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import PageHeader from "../../../components/PageHeader";
import { API } from "../../../services/api";
import { LANGUAGES } from "../../../core/sources/sgg.gov.ma/editions";
import { AREAS } from "../../../core/services/index/areas";
import { TYPES } from "../../../core/services/index/types";

// Every filter of the steering api, in its vocabulary (resources/steering.ts validates the same).
interface Filters {
    dateFrom?: string;
    dateTo?: string;
    language: string[];
    source: string[];
    section: string[];
    type: string[];
    issuer: string[];
    significance?: number;
    area: string[];
    areaMin: number;
}

const EMPTY: Filters = { language: [], source: [], section: [], type: [], issuer: [], area: [], areaMin: 0.5 };

interface Preview {
    issues: { issues: number; prioritized: number; from: string | null; to: string | null };
    texts: { texts: number; prioritized: number };
    sample: { language: string; number: string; date: string; priority: number }[];
}

interface Prioritized {
    language: string;
    number: string;
    date: string;
    priority: number;
    texts: number;
}

function search(filters: Filters): string {
    const parameters = new URLSearchParams();
    const lists: [string, string[]][] = [
        ["language", filters.language],
        ["source", filters.source],
        ["section", filters.section],
        ["type", filters.type],
        ["issuer", filters.issuer],
        ["area", filters.area],
    ];
    for (const [name, values] of lists) if (values.length) parameters.set(name, values.join(","));
    if (filters.dateFrom) parameters.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) parameters.set("dateTo", filters.dateTo);
    if (filters.significance !== undefined) parameters.set("significance", String(filters.significance));
    parameters.set("areaMin", String(filters.areaMin));
    return parameters.toString();
}

async function json(response: Response, what: string): Promise<any> {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `${what}: ${response.status}`);
    return body;
}

// A request that cannot hang the page: it gives up after ten seconds, so a restarting api
// reads as an error, never as numbers that quietly stopped following the filters.
async function request(url: string, what: string, init?: RequestInit): Promise<any> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
        return await json(await fetch(url, { ...init, signal: controller.signal }), what);
    } catch (error) {
        if ((error as Error).name === "AbortError") throw new Error(`${what}: no answer within 10 s`);
        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

export default function Steering() {
    const { t } = useTranslation();
    const navigation = useQueryClient();
    const [filters, setFilters] = useState<Filters>(EMPTY);
    const [priority, setPriority] = useState(5);
    const [scope, setScope] = useState<"issue" | "text">("issue");
    const update = (next: Partial<Filters>) => setFilters((current) => ({ ...current, ...next }));

    // Live preview: every change of the filters asks the api what it targets (counts only).
    const preview = useQuery({
        queryKey: ["steering", "preview", filters],
        queryFn: async (): Promise<Preview> => request(`${API}/steering/preview?${search(filters)}`, "Failed to preview"),
        placeholderData: keepPreviousData,
    });

    const prioritized = useQuery({
        queryKey: ["steering", "prioritized"],
        queryFn: async (): Promise<Prioritized[]> => (await request(`${API}/steering/prioritized`, "Failed to list")).issues,
    });

    const apply = useMutation({
        mutationFn: async (order: { priority: number; scope: "issue" | "text" }) =>
            request(
                `${API}/steering`,
                "Failed to apply",
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...filters, ...order }),
                },
            ),
        onSuccess: (body) => {
            message.success(t("backoffice.steering.applied", { priority: body.priority, changed: body.issues ?? body.texts }));
            navigation.invalidateQueries({ queryKey: ["steering"] });
        },
        onError: (error: Error) => message.error(error.message),
    });

    const counts = preview.data;

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader title={t("backoffice.steering.heading")} description={t("backoffice.steering.description")} />

            <Card title={t("backoffice.steering.filters")} size="small">
                <div className="flex flex-wrap items-end gap-4">
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.dateRange")}
                        <DatePicker.RangePicker
                            onChange={(value) =>
                                update({ dateFrom: value?.[0]?.format("YYYY-MM-DD"), dateTo: value?.[1]?.format("YYYY-MM-DD") })
                            }
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.language")}
                        <Select
                            mode="multiple"
                            allowClear
                            className="min-w-40"
                            value={filters.language}
                            onChange={(language) => update({ language })}
                            options={LANGUAGES.map((language) => ({ value: language, label: language }))}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.source")}
                        <Select
                            mode="tags"
                            allowClear
                            className="min-w-40"
                            value={filters.source}
                            onChange={(source) => update({ source })}
                            options={["text", "digits.solutions"].map((source) => ({ value: source, label: source }))}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.section")}
                        <Select
                            mode="tags"
                            allowClear
                            className="min-w-40"
                            value={filters.section}
                            onChange={(section) => update({ section })}
                            options={["general", "special"].map((section) => ({ value: section, label: section }))}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.type")}
                        <Select
                            mode="multiple"
                            allowClear
                            className="min-w-48"
                            value={filters.type}
                            onChange={(type) => update({ type })}
                            options={TYPES.map((type) => ({ value: type, label: type }))}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.issuer")}
                        <Select mode="tags" allowClear className="min-w-48" value={filters.issuer} onChange={(issuer) => update({ issuer })} />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.areas")}
                        <Select
                            mode="multiple"
                            allowClear
                            className="min-w-56"
                            value={filters.area}
                            onChange={(area) => update({ area })}
                            options={AREAS.map((area) => ({ value: area, label: area }))}
                        />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.areaMin")}
                        <Slider className="!w-40" min={0} max={1} step={0.1} value={filters.areaMin} onChange={(areaMin) => update({ areaMin })} />
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                        {t("backoffice.steering.significance")}
                        <Slider
                            className="!w-40"
                            min={0}
                            max={4}
                            step={1}
                            marks={{ 0: "0", 2: "2", 4: "4" }}
                            value={filters.significance ?? 0}
                            onChange={(value) => update({ significance: value || undefined })}
                        />
                    </label>
                    <Button onClick={() => setFilters(EMPTY)}>{t("backoffice.steering.clearFilters")}</Button>
                </div>
            </Card>

            <Card
                title={
                    <Space>
                        {t("backoffice.steering.preview")}
                        {preview.isFetching && <Tag color="processing">{t("common.loading")}</Tag>}
                    </Space>
                }
                size="small"
            >
                {preview.error ? (
                    <Alert type="error" showIcon message={(preview.error as Error).message} />
                ) : (
                    <div className="flex flex-col gap-4">
                        <Space size="large" wrap>
                            <Statistic title={t("backoffice.steering.matchedIssues")} value={counts?.issues.issues ?? 0} />
                            <Statistic title={t("backoffice.steering.matchedTexts")} value={counts?.texts.texts ?? 0} />
                            <Statistic title={t("backoffice.steering.prioritizedIssues")} value={counts?.issues.prioritized ?? 0} />
                            <Statistic title={t("backoffice.steering.prioritizedTexts")} value={counts?.texts.prioritized ?? 0} />
                            {counts?.issues.from && (
                                <Statistic
                                    title={t("backoffice.steering.dateRange")}
                                    value={`${String(counts.issues.from).slice(0, 10)} → ${String(counts.issues.to).slice(0, 10)}`}
                                />
                            )}
                        </Space>
                        <Table
                            size="small"
                            rowKey={(row) => `${row.language}/${row.number}`}
                            dataSource={counts?.sample ?? []}
                            locale={{ emptyText: <Empty description={t("backoffice.steering.empty")} /> }}
                            columns={[
                                { title: t("backoffice.steering.language"), dataIndex: "language" },
                                { title: t("backoffice.steering.number"), dataIndex: "number" },
                                {
                                    title: t("backoffice.steering.date"),
                                    dataIndex: "date",
                                    render: (value: string) => String(value).slice(0, 10),
                                },
                                {
                                    title: t("backoffice.steering.priority"),
                                    dataIndex: "priority",
                                    render: (value: number) => (value > 0 ? <Tag color="orange">{value}</Tag> : <Tag>0</Tag>),
                                },
                            ]}
                        />
                    </div>
                )}
            </Card>

            <Card title={t("backoffice.steering.apply")} size="small">
                <Space size="large" wrap align="center">
                    <label className="flex items-center gap-2 text-sm">
                        {t("backoffice.steering.priority")}
                        <InputNumber min={0} max={100} value={priority} onChange={(value) => setPriority(value ?? 0)} />
                    </label>
                    <Radio.Group value={scope} onChange={(event) => setScope(event.target.value)}>
                        <Radio.Button value="issue">{t("backoffice.steering.scopeIssue")}</Radio.Button>
                        <Radio.Button value="text">{t("backoffice.steering.scopeText")}</Radio.Button>
                    </Radio.Group>
                    <Popconfirm
                        title={t("backoffice.steering.applyNow", { issues: counts?.issues.issues ?? 0, texts: counts?.texts.texts ?? 0 })}
                        onConfirm={() => apply.mutate({ priority, scope })}
                        disabled={(counts?.issues.issues ?? 0) === 0 && (counts?.texts.texts ?? 0) === 0}
                    >
                        <Button type="primary" loading={apply.isPending} disabled={(counts?.issues.issues ?? 0) === 0 && (counts?.texts.texts ?? 0) === 0}>
                            {t("backoffice.steering.apply")}
                        </Button>
                    </Popconfirm>
                </Space>
            </Card>

            <Card
                title={t("backoffice.steering.prioritized")}
                size="small"
                extra={
                    <Popconfirm title={t("backoffice.steering.clearAll")} onConfirm={() => apply.mutate({ priority: 0, scope: "issue" })}>
                        <Button danger size="small" disabled={!(prioritized.data?.length ?? 0)}>
                            {t("backoffice.steering.clearAll")}
                        </Button>
                    </Popconfirm>
                }
            >
                <Table
                    size="small"
                    rowKey={(row) => `${row.language}/${row.number}`}
                    dataSource={prioritized.data ?? []}
                    locale={{ emptyText: <Empty description={t("backoffice.steering.none")} /> }}
                    pagination={{ pageSize: 10 }}
                    columns={[
                        { title: t("backoffice.steering.language"), dataIndex: "language" },
                        { title: t("backoffice.steering.number"), dataIndex: "number" },
                        { title: t("backoffice.steering.date"), dataIndex: "date", render: (value: string) => String(value).slice(0, 10) },
                        {
                            title: t("backoffice.steering.priority"),
                            dataIndex: "priority",
                            render: (value: number) => (value > 0 ? <Tag color="orange">{value}</Tag> : <Tag>0</Tag>),
                        },
                        { title: t("backoffice.steering.texts"), dataIndex: "texts" },
                    ]}
                />
            </Card>
        </div>
    );
}
