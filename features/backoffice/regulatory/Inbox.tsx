// The inbox: the regulator documents as this organization reads them, with the triage drawer.
// Filters live in the URL (like the registry's), so a link can open a filtered view; the drawer
// holds one document's detail, its state, its assignee and its notes.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Drawer, Input, Select, Space, Table, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { STATES, readDocument, inbox, note, triage, type InboxDocument, type State } from "./api";

const STATE_COLORS: Record<State, string> = {
    new: "blue",
    reading: "gold",
    action: "red",
    dismissed: "default",
    archived: "default",
};

export default function Inbox({ token, slug }: { token: string; slug: string }) {
    const { t } = useTranslation();
    const format = useFormat();
    const client = useQueryClient();
    const [parameters, setParameters] = useSearchParams();
    const [selected, setSelected] = useState<InboxDocument | null>(null);
    const [draft, setDraft] = useState("");

    const page = Number(parameters.get("page") ?? 1);
    const size = Number(parameters.get("size") ?? 20);
    const portal = parameters.get("portal") ?? "";
    const state = parameters.get("state") ?? "";
    const q = parameters.get("q") ?? "";

    function update(next: Record<string, string | number | undefined>) {
        const merged = { portal, state, q, page, size, ...next };
        const result = new URLSearchParams();
        if (merged.portal) result.set("portal", String(merged.portal));
        if (merged.state) result.set("state", String(merged.state));
        if (merged.q) result.set("q", String(merged.q));
        if (Number(merged.page) > 1) result.set("page", String(merged.page));
        if (Number(merged.size) !== 20) result.set("size", String(merged.size));
        setParameters(result);
    }

    const rows = useQuery({
        queryKey: ["regulatory", "inbox", slug, portal, state, q, page, size],
        queryFn: () =>
            inbox(token, slug, {
                "filter[portal]": portal || undefined,
                "filter[state]": state || undefined,
                "filter[q]": q || undefined,
                "page[number]": page,
                "page[size]": size,
                sort: "-date",
            }),
        placeholderData: keepPreviousData,
    });

    const detail = useQuery({
        queryKey: ["regulatory", "document", slug, selected?.id],
        queryFn: () => readDocument(token, slug, selected!.attributes.portal, selected!.attributes.documentId),
        enabled: selected !== null,
    });

    const triaged = useMutation({
        mutationFn: (attributes: { state?: State; assignee?: string | null }) =>
            triage(token, slug, selected!.attributes.portal, selected!.attributes.documentId, attributes),
        onSuccess: () => {
            client.invalidateQueries({ queryKey: ["regulatory"] });
        },
    });

    const noted = useMutation({
        mutationFn: () => note(token, slug, selected!.attributes.portal, selected!.attributes.documentId, draft),
        onSuccess: () => {
            setDraft("");
            client.invalidateQueries({ queryKey: ["regulatory"] });
        },
    });

    const reading = detail.data?.data ?? selected;
    const notes = reading?.attributes.notesList ?? [];

    return (
        <div className="flex flex-col gap-4">
            <Space wrap>
                <Input.Search
                    allowClear
                    placeholder={t("backoffice.regulatory.filters.q")}
                    defaultValue={q}
                    onSearch={(value) => update({ q: value, page: 1 })}
                    style={{ minWidth: 240 }}
                />
                <Select
                    allowClear
                    placeholder={t("backoffice.regulatory.filters.portal")}
                    value={portal || undefined}
                    onChange={(value) => update({ portal: value, page: 1 })}
                    options={[
                        { value: "bam.ma", label: "Bank Al-Maghrib" },
                        { value: "ammc.ma", label: "AMMC" },
                        { value: "anrt.ma", label: "ANRT" },
                        { value: "acaps.ma", label: "ACAPS" },
                    ]}
                    style={{ minWidth: 180 }}
                />
                <Select
                    allowClear
                    placeholder={t("backoffice.regulatory.filters.state")}
                    value={state || undefined}
                    onChange={(value) => update({ state: value, page: 1 })}
                    options={STATES.map((entry) => ({ value: entry, label: t(`backoffice.regulatory.states.${entry}`) }))}
                    style={{ minWidth: 180 }}
                />
            </Space>

            {rows.isError && <Alert type="error" showIcon message={(rows.error as Error).message} />}

            <Table<InboxDocument>
                rowKey="id"
                size="middle"
                scroll={{ x: "max-content" }}
                loading={rows.isFetching}
                dataSource={rows.data?.data}
                onRow={(row) => ({ onClick: () => setSelected(row), style: { cursor: "pointer" } })}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: rows.data?.meta?.total,
                    showSizeChanger: true,
                    showTotal: (total) => t("backoffice.regulatory.total", { total: format.number(total) }),
                    onChange: (next, nextSize) => update({ page: nextSize !== size ? 1 : next, size: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.regulatory.columns.document"),
                        render: (_, row) => (
                            <div className="flex flex-col gap-1">
                                <a href={row.attributes.url} target="_blank" rel="noopener noreferrer" dir="auto" onClick={(event) => event.stopPropagation()}>
                                    {row.attributes.title}
                                </a>
                                <span className="text-xs text-[var(--muted)]" dir="ltr">
                                    {row.attributes.portal}
                                </span>
                            </div>
                        ),
                    },
                    {
                        title: t("backoffice.regulatory.columns.date"),
                        render: (_, row) => (row.attributes.date ? format.day(row.attributes.date) : "—"),
                    },
                    {
                        title: t("backoffice.regulatory.columns.kind"),
                        render: (_, row) =>
                            row.attributes.kind ? (
                                <Tag>{t(`backoffice.regulatory.kinds.${row.attributes.kind}`, { defaultValue: row.attributes.kind })}</Tag>
                            ) : (
                                "—"
                            ),
                    },
                    {
                        title: t("backoffice.regulatory.columns.matched"),
                        render: (_, row) => (row.attributes.watchlists.length ? row.attributes.watchlists.map((name) => <Tag key={name}>{name}</Tag>) : "—"),
                    },
                    {
                        title: t("backoffice.regulatory.columns.state"),
                        render: (_, row) => (
                            <Tag color={STATE_COLORS[row.attributes.state]} className="!me-0">
                                {t(`backoffice.regulatory.states.${row.attributes.state}`)}
                            </Tag>
                        ),
                    },
                    {
                        title: t("backoffice.regulatory.columns.notes"),
                        render: (_, row) => format.number(row.attributes.notes),
                    },
                ]}
            />

            <Drawer
                open={selected !== null}
                onClose={() => setSelected(null)}
                width={640}
                title={reading?.attributes.title}
                extra={
                    reading?.attributes.changed && (
                        <Tag color="orange">{t("backoffice.regulatory.changed")}</Tag>
                    )
                }
            >
                {reading && (
                    <div className="flex flex-col gap-6">
                        <Descriptions column={1} size="small">
                            <Descriptions.Item label={t("backoffice.regulatory.columns.kind")}>
                                {reading.attributes.kind
                                    ? t(`backoffice.regulatory.kinds.${reading.attributes.kind}`, { defaultValue: reading.attributes.kind })
                                    : "—"}
                            </Descriptions.Item>
                            <Descriptions.Item label={t("backoffice.regulatory.columns.portal")}>{reading.attributes.portal}</Descriptions.Item>
                            <Descriptions.Item label={t("backoffice.regulatory.columns.section")}>{reading.attributes.section ?? "—"}</Descriptions.Item>
                            <Descriptions.Item label={t("backoffice.regulatory.columns.date")}>
                                {reading.attributes.date ? format.day(reading.attributes.date) : "—"}
                            </Descriptions.Item>
                            <Descriptions.Item label={t("backoffice.regulatory.source")}>
                                <a href={reading.attributes.url} target="_blank" rel="noopener noreferrer">
                                    {t("backoffice.regulatory.pdf")}
                                </a>
                            </Descriptions.Item>
                        </Descriptions>

                        <div className="flex flex-wrap items-center gap-3">
                            <Select
                                value={reading.attributes.state}
                                onChange={(value) => triaged.mutate({ state: value })}
                                options={STATES.map((entry) => ({ value: entry, label: t(`backoffice.regulatory.states.${entry}`) }))}
                                style={{ minWidth: 180 }}
                                loading={triaged.isPending}
                            />
                            {reading.attributes.assignee ? (
                                <Button onClick={() => triaged.mutate({ assignee: null })}>{t("backoffice.regulatory.unassign")}</Button>
                            ) : (
                                <Button onClick={() => triaged.mutate({ assignee: "@me" })}>{t("backoffice.regulatory.assignToMe")}</Button>
                            )}
                        </div>

                        {reading.attributes.text && (
                            <div className="flex flex-col gap-2">
                                <strong>{t("backoffice.regulatory.text")}</strong>
                                <div
                                    dir="auto"
                                    className="max-h-64 overflow-auto whitespace-pre-wrap border border-[var(--line)] rounded-[var(--radius)] p-3 text-sm"
                                >
                                    {reading.attributes.text}
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col gap-3">
                            <strong>{t("backoffice.regulatory.notes")}</strong>
                            {notes.length === 0 && <span className="text-[var(--muted)]">{t("backoffice.regulatory.noNotes")}</span>}
                            {notes.map((entry) => (
                                <div key={entry.id} className="border-s-2 border-[var(--line)] ps-3">
                                    <div className="text-xs text-[var(--muted)]">
                                        {entry.subject} · {format.moment(entry.createdAt)}
                                    </div>
                                    <div dir="auto" className="whitespace-pre-wrap">
                                        {entry.body}
                                    </div>
                                </div>
                            ))}
                            <Input.TextArea
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                placeholder={t("backoffice.regulatory.notePlaceholder")}
                                autoSize={{ minRows: 2, maxRows: 6 }}
                            />
                            <Button type="primary" disabled={!draft.trim()} loading={noted.isPending} onClick={() => noted.mutate()} className="self-start">
                                {t("backoffice.regulatory.addNote")}
                            </Button>
                        </div>
                    </div>
                )}
            </Drawer>
        </div>
    );
}
