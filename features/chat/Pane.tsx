import { CloseOutlined, ExportOutlined, PaperClipOutlined, PushpinOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Empty, Segmented, Spin, Tabs, Tag, Tooltip } from "antd";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import Act from "../../components/Act";
import Companion from "../../components/rules/Companion";
import { API } from "../../services/api";
import type { Source } from "../../services/chat/scope";
import { useFormat } from "../../services/i18n/format";
import { useTypeName } from "../explorer/Entries";
import { get, pdf, type Issue, type Text } from "../explorer/api";
import { explorerPath, targetKey, type Target, type View } from "./workbench";

// The reader pane: the corpus beside the thread. Whatever an answer points at opens here - a
// text in a tab of its own, at the article it was cited for - and from there the professional
// drills without leaving the conversation: the act and its articles, the text as it was read,
// what the act cites and what cites it (each one a tab away), the rules read out of it, the
// printed page. A text or one article goes back to the question as a reference, or into the
// dossier as a pinned source.

export interface Tab extends Target {
    key: string;
    // Counted on every opening: the same article asked for again is jumped to again.
    nonce: number;
}

// A line that only marks where a printed page begins ("[page 1246]").
const PAGE = /^\[page\s+(\S+)\]$/;

// One edge of the citation graph (/refs), reduced to what the pane shows.
interface Edge {
    id: string;
    attributes: { language: string; issue: string; position: number; href: string; eId: string | null; term: string | null; targetDoctype: string | null; targetNumber: string | null; resolved: boolean };
    relationships: { act: { data: { id: string } }; target?: { data: { id: string } } };
}

// `ar/2315/14`, as the resource ids spell an act.
function parse(id: string): Target | null {
    const parts = id.split("/");
    if (parts.length !== 3 || !/^\d+$/.test(parts[2]!)) return null;
    return { language: parts[0]!, issue: parts[1]!, position: Number(parts[2]) };
}

// An act named by its title, looked up when the row is shown.
function Title({ target }: { target: Target }) {
    const { t } = useTranslation();
    const act = useQuery({
        queryKey: ["chat", "pane", "title", targetKey(target)],
        queryFn: () => get<{ data: { attributes: { title: string | null; date: string | null } } }>(`/akns/${encodeURIComponent(target.language)}/${encodeURIComponent(target.issue)}/${target.position}`),
        staleTime: 60 * 60 * 1000,
        retry: false,
    });
    return <span dir="auto">{act.data?.data.attributes.title ?? (act.isPending ? "…" : `${t("explorer.issueNumber", { number: target.issue })} · ${target.position}`)}</span>;
}

// The two directions of the citation graph from one act: what it cites, in the order it cites,
// and the acts of the corpus that cite it - every row a way further in.
function Citations({ tab, onOpen }: { tab: Tab; onOpen: (target: Target) => void }) {
    const { t } = useTranslation();
    const suffix = `${encodeURIComponent(tab.language)}/${encodeURIComponent(tab.issue)}/${tab.position}`;
    const cites = useQuery({
        queryKey: ["chat", "pane", "cites", tab.key],
        queryFn: () => get<{ data: Edge[] }>(`/refs/${suffix}`),
        retry: false,
    });
    const cited = useQuery({
        queryKey: ["chat", "pane", "cited", tab.key],
        queryFn: () => get<{ data: Edge[]; meta: { total: number } }>("/refs", { "filter[cited]": tab.key, "page[size]": "100" }),
        retry: false,
    });

    // One row per cited work, with every place this act cites it from.
    const works = new Map<string, { edge: Edge; places: string[] }>();
    for (const edge of cites.data?.data ?? []) {
        const row = works.get(edge.attributes.href) ?? { edge, places: [] };
        if (edge.attributes.eId && !row.places.includes(edge.attributes.eId)) row.places.push(edge.attributes.eId);
        works.set(edge.attributes.href, row);
    }
    // One row per citing act, with every place it cites from.
    const citing = new Map<string, { target: Target; places: string[] }>();
    for (const edge of cited.data?.data ?? []) {
        const target = parse(edge.relationships.act.data.id);
        if (!target) continue;
        const row = citing.get(edge.relationships.act.data.id) ?? { target, places: [] };
        if (edge.attributes.eId && !row.places.includes(edge.attributes.eId)) row.places.push(edge.attributes.eId);
        citing.set(edge.relationships.act.data.id, row);
    }

    const place = (target: Target, eId: string) => (
        <Button key={eId} size="small" type="text" className="!px-1 !text-xs font-mono" onClick={() => onOpen({ ...target, eId, view: "act" })}>
            {eId}
        </Button>
    );

    return (
        <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-2">
                <h4 className="text-sm font-medium m-0">
                    {t("chat.pane.cites")} {cites.data && <span className="text-[var(--muted)]">({works.size})</span>}
                </h4>
                {cites.isPending ? (
                    <Spin size="small" />
                ) : works.size === 0 ? (
                    <p className="text-sm text-[var(--muted)] m-0">{t("chat.pane.citesNone")}</p>
                ) : (
                    <ul className="flex flex-col gap-2 list-none p-0 m-0">
                        {[...works.values()].map(({ edge, places }) => {
                            const target = edge.relationships.target ? parse(edge.relationships.target.data.id) : null;
                            const name = edge.attributes.term || [edge.attributes.targetDoctype, edge.attributes.targetNumber].filter(Boolean).join(" ") || edge.attributes.href;
                            return (
                                <li key={edge.attributes.href} className="border border-[var(--line)] rounded px-3 py-2 flex flex-col gap-1">
                                    <div className="flex flex-wrap items-baseline gap-2">
                                        {target ? (
                                            <Button type="link" className="!p-0 !h-auto text-start whitespace-normal" onClick={() => onOpen(target)}>
                                                <span dir="auto">{name}</span>
                                            </Button>
                                        ) : (
                                            <span dir="auto" className="text-sm">
                                                {name}
                                            </span>
                                        )}
                                        {!target && <Tag className="!me-0">{t("chat.pane.notInCorpus")}</Tag>}
                                    </div>
                                    {places.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--muted)]">
                                            {t("chat.pane.citedFrom")} {places.map((eId) => place(tab, eId))}
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
            <section className="flex flex-col gap-2">
                <h4 className="text-sm font-medium m-0">
                    {t("chat.pane.citedBy")} {cited.data && <span className="text-[var(--muted)]">({citing.size})</span>}
                </h4>
                {cited.isPending ? (
                    <Spin size="small" />
                ) : citing.size === 0 ? (
                    <p className="text-sm text-[var(--muted)] m-0">{t("chat.pane.citedByNone")}</p>
                ) : (
                    <ul className="flex flex-col gap-2 list-none p-0 m-0">
                        {[...citing.values()].map(({ target, places }) => (
                            <li key={targetKey(target)} className="border border-[var(--line)] rounded px-3 py-2 flex flex-col gap-1">
                                <Button type="link" className="!p-0 !h-auto text-start whitespace-normal self-start" onClick={() => onOpen(target)}>
                                    <Title target={target} />
                                </Button>
                                {places.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--muted)]">
                                        {t("chat.pane.citedFrom")} {places.map((eId) => place(target, eId))}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

function Reader({
    tab,
    onOpen,
    onReference,
    onPin,
    onTitle,
}: {
    tab: Tab;
    onOpen: (target: Target) => void;
    onReference: (source: Source) => void;
    onPin?: (source: Source) => void;
    onTitle: (key: string, title: string) => void;
}) {
    const { t } = useTranslation();
    const format = useFormat();
    const typeName = useTypeName();
    const suffix = `${encodeURIComponent(tab.language)}/${encodeURIComponent(tab.issue)}`;

    const text = useQuery({
        queryKey: ["explorer", "text", tab.language, tab.issue, String(tab.position)],
        queryFn: () => get<{ data: Text }>(`/texts/${suffix}/${tab.position}`),
        retry: false,
    });
    // The tab is named by its text once it is known - an answer may have opened it by address alone.
    const named = text.data?.data.attributes.title ?? null;
    useEffect(() => {
        if (named && named !== tab.title) onTitle(tab.key, named);
    }, [named, tab.key, tab.title, onTitle]);
    const issue = useQuery({
        queryKey: ["explorer", "issue", tab.language, tab.issue],
        queryFn: () => get<{ data: Issue }>(`/issues/${suffix}`),
        retry: false,
    });
    const act = text.data?.data.relationships?.akn ?? null;
    // The rules read out of the act, when a companion is stored: a view of their own.
    const rules = useQuery({
        queryKey: ["chat", "pane", "rules", tab.key],
        queryFn: async (): Promise<string | null> => {
            const response = await fetch(new URL(`/akns/${suffix}/${tab.position}/rules`, API));
            return response.ok ? response.text() : null;
        },
        enabled: act !== null,
        staleTime: 60 * 60 * 1000,
        retry: false,
    });

    if (text.isPending) {
        return (
            <div className="grow flex items-center justify-center">
                <Spin />
            </div>
        );
    }
    if (text.isError) {
        // An entry the corpus lists but has not read yet: the explorer still has its line.
        return (
            <div className="p-4 flex flex-col gap-3">
                <Alert type="info" showIcon message={t("explorer.textNotAvailable")} />
                <a href={explorerPath({ language: tab.language, issue: tab.issue, position: tab.position })} target="_blank" rel="noopener noreferrer">
                    {t("chat.pane.explorer")} <ExportOutlined />
                </a>
            </div>
        );
    }

    const { attributes } = text.data.data;
    const source = issue.data ? pdf(issue.data.data) : undefined;
    const views: View[] = [...(act ? (["act"] as const) : []), "text", ...(act ? (["citations"] as const) : []), ...(rules.data ? (["rules"] as const) : []), ...(source ? (["pdf"] as const) : [])];
    const wanted = tab.view ?? (act ? "act" : "text");
    const view = views.includes(wanted) ? wanted : act ? "act" : "text";
    const whole: Source = { language: tab.language, issue: tab.issue, position: tab.position, title: attributes.title, date: attributes.date };
    const show = (next: View, eId?: string) => onOpen({ language: tab.language, issue: tab.issue, position: tab.position, view: next, ...(eId ? { eId } : {}) });

    return (
        <div className="grow min-h-0 flex flex-col">
            <header className="px-4 pt-3 pb-3 flex flex-col gap-2 border-b border-[var(--line)]">
                <h3 className="m-0 text-base font-semibold leading-7 line-clamp-3" dir="auto">
                    {attributes.title ?? t("explorer.untitled")}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    {attributes.type && <Tag className="!me-0">{typeName(attributes.type)}</Tag>}
                    {attributes.textNumber && <span dir="ltr">{attributes.textNumber}</span>}
                    {attributes.date && <span>{format.day(attributes.date)}</span>}
                    <span>
                        {t("explorer.issueNumber", { number: tab.issue })} · {tab.language}
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Tooltip title={t("chat.pane.referenceHelp")}>
                        <Button size="small" icon={<PaperClipOutlined />} onClick={() => onReference(whole)}>
                            {t("chat.pane.reference")}
                        </Button>
                    </Tooltip>
                    {onPin && (
                        <Tooltip title={t("chat.pane.pinHelp")}>
                            <Button size="small" icon={<PushpinOutlined />} onClick={() => onPin(whole)}>
                                {t("chat.pane.pin")}
                            </Button>
                        </Tooltip>
                    )}
                    <Button size="small" type="text" href={explorerPath({ ...tab, eId: view === "act" ? tab.eId : undefined })} target="_blank" rel="noopener noreferrer" icon={<ExportOutlined />}>
                        {t("chat.pane.explorer")}
                    </Button>
                </div>
                <Segmented
                    size="small"
                    className="self-start max-w-full overflow-x-auto"
                    value={view}
                    onChange={(value) => show(value as View, value === "act" ? tab.eId : undefined)}
                    options={views.map((value) => ({ value, label: t(`chat.pane.views.${value}`) }))}
                />
            </header>
            {view === "pdf" && source ? (
                <iframe
                    key={`${source}#${attributes.pdfStart ?? 1}`}
                    src={attributes.pdfStart ? `${source}#page=${attributes.pdfStart}` : source}
                    title={t("explorer.issueNumber", { number: tab.issue })}
                    className="grow w-full border-0"
                />
            ) : (
                <div className="grow min-h-0 overflow-y-auto px-4 py-4">
                    {view === "act" && act ? (
                        <Act
                            key={tab.nonce}
                            language={tab.language}
                            number={tab.issue}
                            position={tab.position}
                            meta={act.meta}
                            embedded={{
                                anchor: tab.eId,
                                anchorLabel: t("chat.pane.referenceArticle"),
                                onAnchor: (eId, label) => onReference({ ...whole, eId, label }),
                                onText: (found) => onOpen({ language: found.language, issue: found.issue, position: Number(found.position) }),
                            }}
                        />
                    ) : view === "citations" ? (
                        <Citations tab={tab} onOpen={onOpen} />
                    ) : view === "rules" && rules.data ? (
                        // The companion's "in the act" links are the explorer's; here they turn to the act view.
                        <div
                            onClickCapture={(event) => {
                                const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[href*='view=akn']");
                                if (!link) return;
                                event.preventDefault();
                                event.stopPropagation();
                                show("act", decodeURIComponent(new URL(link.href).hash.slice(1)) || undefined);
                            }}
                        >
                            <Companion xml={rules.data} language={tab.language} />
                        </div>
                    ) : (
                        <div dir={tab.language === "ar" ? "rtl" : "ltr"} lang={tab.language} className="law">
                            {attributes.lines.map((line, index) => {
                                const page = line.match(PAGE);
                                return page ? (
                                    <div key={index} className="my-4 text-center text-xs text-[var(--muted)]" dir="ltr">
                                        — {page[1]} —
                                    </div>
                                ) : (
                                    <div key={index}>{line || " "}</div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default function Pane({
    tabs,
    active,
    onActive,
    onClose,
    onCloseAll,
    onOpen,
    onReference,
    onPin,
    onTitle,
}: {
    tabs: Tab[];
    active: string | undefined;
    onActive: (key: string) => void;
    onClose: (key: string) => void;
    onCloseAll: () => void;
    onOpen: (target: Target) => void;
    onReference: (source: Source) => void;
    // Present when a dossier is open: a source can be pinned to it.
    onPin?: (source: Source) => void;
    onTitle: (key: string, title: string) => void;
}) {
    const { t } = useTranslation();
    const current = tabs.find((tab) => tab.key === active) ?? tabs[tabs.length - 1];
    if (!current) {
        return (
            <div className="h-full flex items-center justify-center p-6">
                <Empty description={t("chat.pane.empty")} />
            </div>
        );
    }
    return (
        <div className="h-full min-h-0 flex flex-col bg-[var(--surface)]">
            <Tabs
                type="editable-card"
                hideAdd
                size="small"
                className="chat-pane-tabs shrink-0 px-2 pt-2"
                activeKey={current.key}
                onChange={onActive}
                onEdit={(key, action) => action === "remove" && typeof key === "string" && onClose(key)}
                tabBarExtraContent={
                    <Tooltip title={t("chat.pane.close")}>
                        <Button size="small" type="text" icon={<CloseOutlined />} onClick={onCloseAll} aria-label={t("chat.pane.close")} />
                    </Tooltip>
                }
                items={tabs.map((tab) => ({
                    key: tab.key,
                    label: (
                        <span dir="auto" className="inline-block max-w-40 truncate align-bottom" title={tab.title ?? undefined}>
                            {tab.title ?? `${tab.issue} · ${tab.position}`}
                        </span>
                    ),
                }))}
            />
            <Reader key={current.key} tab={current} onOpen={onOpen} onReference={onReference} onPin={onPin} onTitle={onTitle} />
        </div>
    );
}
