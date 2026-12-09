import { API } from "../../../services/api";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Popconfirm, Segmented, Select, Table, Tag, Tooltip } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { useSession } from "../../../services/identity";
import { textPath } from "../texts";
import FlagTag, { detailText } from "./tags";
import PageHeader from "../../../components/PageHeader";

// A flag as the api lists it (JSON:API resource, see openapi.yaml): one rule one of core's stages
// failed on one subject — an entry of an issue's index, or the text the entry announces — and the
// state core's review stage keeps it in. This queue reads them; decisions are posted as orders
// (POST /flags/:id/decisions) that core's stage applies: it is the sole writer of a flag's state.
interface Flag {
    id: string;
    attributes: {
        language: string;
        issue: string;
        position: number;
        subject: "entry" | "text";
        code: string;
        severity: string;
        state: "open" | "resolved" | "dismissed";
        detail: unknown;
        resolutions: number;
        title: string | null;
        textNumber: string | null;
        raisedAt: string;
        detectedAt: string;
        resolvedAt: string | null;
        dismissedAt: string | null;
        dismissedBy: string | null;
        dismissalNote: string | null;
    };
}

interface Page {
    data: Flag[];
    meta: { total: number };
}

// Core's words: the states a flag moves through, the subjects it hangs on, the severities it comes
// in (core/services/flags/rules.ts). "any" stands for every one, whatever the filter.
const STATES = ["open", "resolved", "dismissed"] as const;
const SUBJECTS = ["entry", "text"] as const;
const SEVERITIES = ["serious", "warning", "note"] as const;
const ANY = "any";

const STATE_COLORS = { open: "processing", resolved: "success", dismissed: "default" } as const;

// Every flag of every subject and language: the review queue core's stages feed.
export default function Queue() {
    const { t } = useTranslation();
    const format = useFormat();
    const session = useSession();
    const navigation = useQueryClient();
    const [parameters, setParameters] = useSearchParams();
    const page = Number(parameters.get("page")) || 1;
    const size = Number(parameters.get("size")) || 20;
    const language = ["ar", "fr"].includes(parameters.get("language") ?? "") ? (parameters.get("language") as string) : undefined;
    // The queue opens on what waits for review (the open flags); "any" is every state there is.
    const requested = parameters.get("state") ?? "open";
    const state = (STATES as readonly string[]).includes(requested) || requested === ANY ? (requested as (typeof ANY | (typeof STATES)[number])) : "open";
    const subject = (SUBJECTS as readonly string[]).includes(parameters.get("subject") ?? "") ? (parameters.get("subject") as (typeof SUBJECTS)[number]) : ANY;
    const severity = (SEVERITIES as readonly string[]).includes(parameters.get("severity") ?? "") ? (parameters.get("severity") as (typeof SEVERITIES)[number]) : ANY;

    const [dismissing, setDismissing] = useState<Flag | null>(null);
    const [note, setNote] = useState("");

    const query = useQuery({
        queryKey: ["flags", "list", language, state, subject, severity, page, size],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/flags", API);
            url.search = new URLSearchParams({
                ...(language ? { "filter[language]": language } : {}),
                ...(state !== ANY ? { "filter[state]": state } : {}),
                ...(subject !== ANY ? { "filter[subject]": subject } : {}),
                ...(severity !== ANY ? { "filter[severity]": severity } : {}),
                "page[number]": String(page),
                "page[size]": String(size),
            }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load flags: ${response.status}`);
            return body;
        },
        placeholderData: keepPreviousData,
    });

    // A person's word posted as an order for core's review stage, signed with the session's name.
    const decide = useMutation({
        mutationFn: async (order: { flag: Flag; action: "dismiss" | "reopen"; note?: string }) => {
            const response = await fetch(new URL(`/flags/${order.flag.id}/decisions`, API), {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/vnd.api+json" },
                body: JSON.stringify({
                    action: order.action,
                    ...(order.action === "dismiss" && order.note?.trim() ? { note: order.note.trim() } : {}),
                    by: (session.client.tokenParsed as { preferred_username?: string } | undefined)?.preferred_username ?? "backoffice",
                }),
            });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to record the decision: ${response.status}`);
            return body;
        },
        onSuccess: () => navigation.invalidateQueries({ queryKey: ["flags", "list"] }),
    });

    type Filters = { language?: string; page: number; size: number; state?: string; subject?: string; severity?: string };

    function update(next: Partial<Filters>) {
        const merged: Filters = { language, page, size, state, subject, severity, ...next };
        const result = new URLSearchParams();
        if (merged.language) result.set("language", merged.language);
        if (merged.page > 1) result.set("page", String(merged.page));
        if (merged.size !== 20) result.set("size", String(merged.size));
        if (merged.state && merged.state !== "open") result.set("state", merged.state);
        if (merged.subject && merged.subject !== ANY) result.set("subject", merged.subject);
        if (merged.severity && merged.severity !== ANY) result.set("severity", merged.severity);
        setParameters(result);
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.flags.heading")}
                description={t("backoffice.flags.queue")}
                actions={
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <Segmented
                                value={language ?? ANY}
                                options={[
                                    { label: t("backoffice.flags.any"), value: ANY },
                                    { label: t("common.editions.ar"), value: "ar" },
                                    { label: t("common.editions.fr"), value: "fr" },
                                ]}
                                onChange={(value) => update({ language: value === ANY ? undefined : (value as string), page: 1 })}
                            />
                            <Select<string>
                                className="w-40"
                                value={state}
                                options={[
                                    { value: ANY, label: t("backoffice.flags.any") },
                                    ...STATES.map((value) => ({ value, label: t(`backoffice.flags.states.${value}`) })),
                                ]}
                                onChange={(value) => update({ state: value as Filters["state"], page: 1 })}
                            />
                            <Select<string>
                                className="w-36"
                                value={subject}
                                options={[
                                    { value: ANY, label: t("backoffice.flags.any") },
                                    ...SUBJECTS.map((value) => ({ value, label: t(`backoffice.flags.subjects.${value}`) })),
                                ]}
                                onChange={(value) => update({ subject: value as Filters["subject"], page: 1 })}
                            />
                            <Select<string>
                                className="w-36"
                                value={severity}
                                options={[
                                    { value: ANY, label: t("backoffice.flags.any") },
                                    ...SEVERITIES.map((value) => ({ value, label: t(`backoffice.flags.severities.${value}`) })),
                                ]}
                                onChange={(value) => update({ severity: value as Filters["severity"], page: 1 })}
                            />
                        </div>
                    </>
                }
            />
            <Table<Flag>
                rowKey="id"
                size="middle"
                scroll={{ x: "max-content" }}
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: (query.error as Error).message } : undefined}
                pagination={{
                    current: page,
                    pageSize: size,
                    total: query.data?.meta.total,
                    showSizeChanger: true,
                    showTotal: (total) => t("backoffice.flags.total", { total: format.number(total) }),
                    onChange: (nextPage, nextSize) => update({ page: nextSize !== size ? 1 : nextPage, size: nextSize }),
                }}
                columns={[
                    {
                        title: t("backoffice.flags.state"),
                        render: (_, { attributes }) => (
                            <Tooltip
                                title={
                                    attributes.state === "dismissed"
                                        ? [attributes.dismissedBy, attributes.dismissedAt ? format.day(attributes.dismissedAt) : undefined, attributes.dismissalNote]
                                            .filter(Boolean)
                                            .join(" · ")
                                        : attributes.state === "resolved"
                                          ? format.day(attributes.resolvedAt ?? "")
                                          : undefined
                                }
                            >
                                <Tag color={STATE_COLORS[attributes.state]} className="me-0">
                                    {t("backoffice.flags.states." + attributes.state)}
                                </Tag>
                            </Tooltip>
                        ),
                    },
                    {
                        title: t("backoffice.flags.rule"),
                        render: (_, { attributes }) => <FlagTag flag={attributes} />,
                    },
                    {
                        title: t("backoffice.flags.subject"),
                        render: (_, { attributes }) => (
                            <Link to={subjectPath(attributes.subject, attributes.language, attributes.issue, attributes.position)}>
                                {t("backoffice.flags.subjects." + attributes.subject)} #{attributes.position}
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.entries.issue"),
                        render: (_, { attributes }) => (
                            <Link
                                to={`/backoffice/gazette/${attributes.language}/${encodeURIComponent(attributes.issue)}?tab=${
                                    attributes.subject === "entry" ? "entries" : "texts"
                                }`}
                            >
                                {attributes.issue}
                            </Link>
                        ),
                    },
                    {
                        title: t("backoffice.entries.title"),
                        render: (_, { attributes }) => (
                            <div dir="auto" className="max-w-xl whitespace-normal">
                                {attributes.textNumber && <span dir="ltr" className="me-1">{attributes.textNumber},</span>}
                                {attributes.title ?? "–"}
                            </div>
                        ),
                    },
                    {
                        title: t("backoffice.flags.detail"),
                        render: (_, { attributes }) => <span dir="auto">{detailText(attributes.detail) ?? "–"}</span>,
                    },
                    {
                        title: t("backoffice.flags.raised"),
                        render: (_, { attributes }) => (
                            <Tooltip title={[t("backoffice.flags.detected", { when: format.day(attributes.detectedAt) }), attributes.resolutions > 0 ? t("backoffice.flags.reopened", { count: attributes.resolutions }) : undefined].filter(Boolean).join(" — ")}>
                                {format.day(attributes.raisedAt)}
                            </Tooltip>
                        ),
                    },
                    {
                        title: t("backoffice.flags.decide"),
                        render: (_, flag) => (
                            <div className="flex gap-2">
                                {flag.attributes.state === "dismissed" ? (
                                    <Popconfirm title={t("backoffice.flags.reopenConfirm")} onConfirm={() => decide.mutate({ flag, action: "reopen" })}>
                                        <Button size="small" disabled={decide.isPending}>
                                            {t("backoffice.flags.reopen")}
                                        </Button>
                                    </Popconfirm>
                                ) : (
                                    <Button
                                        size="small"
                                        onClick={() => {
                                            setNote("");
                                            setDismissing(flag);
                                        }}
                                    >
                                        {t("backoffice.flags.dismiss")}
                                    </Button>
                                )}
                            </div>
                        ),
                    },
                ]}
            />
            <Modal
                open={dismissing !== null}
                title={t("backoffice.flags.dismissTitle")}
                okText={t("backoffice.flags.dismiss")}
                confirmLoading={decide.isPending}
                onCancel={() => setDismissing(null)}
                onOk={() =>
                    decide.mutate(
                        { flag: dismissing!, action: "dismiss", note },
                        {
                            onSuccess: () => setDismissing(null),
                        },
                    )
                }
            >
                {dismissing && (
                    <div className="flex flex-col gap-4">
                        <p className="me-0">
                            <FlagTag flag={dismissing.attributes} />
                        </p>
                        <p className="text-[var(--muted)]">{t("backoffice.flags.dismissNote")}</p>
                        {decide.isError && <p className="text-[var(--fail)]">{(decide.error as Error)?.message}</p>}
                        <Input.TextArea value={note} onChange={(event) => setNote(event.target.value)} placeholder={t("backoffice.flags.note")} rows={2} />
                    </div>
                )}
            </Modal>
        </div>
    );
}

// Where a flag's subject is reviewed: an entry on its issue's entries tab (entries have no page of
// their own), a text on its own page.
function subjectPath(subject: "entry" | "text", language: string, issue: string, position: number) {
    return subject === "entry"
        ? `/backoffice/gazette/${language}/${encodeURIComponent(issue)}?tab=entries`
        : textPath(language, issue, position);
}
