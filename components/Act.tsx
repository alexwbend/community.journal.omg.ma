// The act face of a text, for both interfaces: the Akoma Ntoso document rendered with the
// Laws.Africa component (the html from /akns/…/akn.html, the same stylesheet the issue transform
// serves), read on the page's own scroll: a table of contents beside it (a drawer when the room is
// short), a copy-link on each article, tables that scroll on their own, references to other acts
// resolved when asked — and the mechanical gate as trust, with the act's own travel kit: download
// (the stored document, or its rendering), share (this view's URL, its fragment riding any eId).
import { defineCustomElement as defineAkomaNtoso } from "@lawsafrica/law-widgets/dist/components/la-akoma-ntoso";
import { Alert, Button, Drawer, Space, Spin, Tag, Tooltip, Typography, message } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { API } from "../services/api";
import { prepare } from "./act/prepare";
import { resolve, type Resolution } from "./act/refs";
import Contents from "./act/Contents";
import "./act/act.css";

defineAkomaNtoso();

// What the text's relationship to its act carries (resources/texts.ts): the gate's verdict and
// who converted it. Nothing else distinguishes the act from its text.
export interface ActMeta {
    valid: boolean;
    fidelity: number;
    precision: number;
    source: string;
}

export interface TextAddress {
    language: string;
    issue: string;
    position: string;
}

export function actSuffix(language: string, number: string, position: string | number): string {
    return `${encodeURIComponent(language)}/${encodeURIComponent(number)}/${encodeURIComponent(String(position))}`;
}

// The room the contents column needs beside the text: below it they open from a button.
const WIDE = 880;

function useWidth() {
    const reference = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = reference.current;
        if (!element) return;
        setWidth(element.getBoundingClientRect().width);
        const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return [reference, width] as const;
}

// An element named by an eId: as the html carries it, or — for an attachment's, which the act's
// own rules companion spells `att_1__art_1` — without the attachment prefix.
function anchor(id: string): HTMLElement | null {
    return document.getElementById(id) ?? document.getElementById(id.replace(/^att_\d+__/, ""));
}

// The same, inside one document: a pane's reader must not land on another surface's element.
function within(root: HTMLElement | null, id: string): HTMLElement | null {
    if (!root) return null;
    const find = (name: string) => root.querySelector<HTMLElement>(`[id="${CSS.escape(name)}"]`);
    return find(id) ?? find(id.replace(/^att_\d+__/, ""));
}

interface Tip {
    rect: DOMRect;
    content: ReactNode;
}

// The reader inside another surface's pane (the chat's workbench) instead of on a page of its
// own: it keeps off the page's address - the anchor to stand at is given, not read from the URL,
// and nothing is written back - and hands its two gestures to its host: the button on an article
// (`onAnchor`, with the article's number as printed; `anchorLabel` names what it does there), and
// a resolved reference to another text (`onText`, instead of navigating away).
export interface Embedding {
    anchor?: string;
    anchorLabel?: string;
    onAnchor?: (id: string, label: string) => void;
    onText?: (text: TextAddress) => void;
}

// An act's document, from its rendered html: the reader both interfaces share, and the gazette
// issue's rendering too. `toolbar` adds to the buttons the act's own.
export function ActReader(properties: {
    html: string;
    language: string;
    meta?: ActMeta;
    links?: { xml: string; html: string };
    // Where a resolved reference opens, when a text of the corpus reads its work.
    textHref?: (text: TextAddress) => string;
    toolbar?: ReactNode;
    embedded?: Embedding;
}) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const client = useQueryClient();
    const { html, language, meta, links, textHref, toolbar, embedded } = properties;
    const direction = language === "ar" ? "rtl" : "ltr";
    const hosted = embedded !== undefined;
    const at = embedded?.anchor;
    // The host's callbacks as they are now, for listeners made once.
    const host = useRef(embedded);
    host.current = embedded;

    const prepared = useMemo(() => prepare(html, embedded?.anchorLabel ?? t("act.copyLink")), [html, t, embedded?.anchorLabel]);
    const [box, width] = useWidth();
    const wide = width >= WIDE;
    const [open, setOpen] = useState(false);
    const document_ = useRef<HTMLDivElement>(null);
    const [tip, setTip] = useState<Tip | null>(null);
    const [active, setActive] = useState<string | undefined>();

    // A shared address may carry an eId anchor (#art_3): the document mounts after this page, so the
    // browser's own jump happens too early — take it once the document is in, and on every change.
    // Hosted, the anchor is the host's word, looked up inside this document only.
    useEffect(() => {
        if (hosted) {
            // The element asked for is stood at, and marked: in a pane the eye needs telling
            // which provision the answer meant.
            document_.current?.querySelector(".act-target")?.classList.remove("act-target");
            const element = at ? within(document_.current, at) : null;
            element?.classList.add("act-target");
            element?.scrollIntoView({ block: "start" });
            return;
        }
        const jump = () => {
            if (!window.location.hash) return;
            anchor(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
        };
        jump();
        window.addEventListener("hashchange", jump);
        return () => window.removeEventListener("hashchange", jump);
    }, [prepared, hosted, at]);

    // The heading being read, for the contents.
    useEffect(() => {
        const elements = prepared.headings.map((heading) => document.getElementById(heading.id)).filter((element): element is HTMLElement => element !== null);
        if (elements.length === 0) return;
        const visible = new Set<string>();
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) (entry.isIntersecting ? visible.add(entry.target.id) : visible.delete(entry.target.id));
                const first = elements.find((element) => visible.has(element.id));
                if (first) setActive(first.id);
            },
            { rootMargin: "0px 0px -70% 0px" },
        );
        for (const element of elements) observer.observe(element);
        return () => observer.disconnect();
    }, [prepared]);

    const settle = useCallback(
        async (link: HTMLElement): Promise<Resolution | null> => {
            const href = link.dataset.ref;
            if (!href) return null;
            if (link.dataset.resolution) return JSON.parse(link.dataset.resolution) as Resolution;
            link.dataset.state = "pending";
            const result: Resolution = await resolve(client, href, language).catch(() => ({ status: "none" }));
            const address = result.status === "work" && result.text && textHref ? textHref(result.text) : null;
            link.dataset.resolution = JSON.stringify(result);
            link.dataset.state = address ? "link" : result.status === "work" ? "work" : "none";
            if (address) link.dataset.to = address;
            return result;
        },
        [client, language, textHref],
    );

    const explain = useCallback(
        (link: HTMLElement, result: Resolution | null): ReactNode => {
            const href = link.dataset.ref ?? "";
            const name = <span className="iri">{href}</span>;
            if (!result) return t("act.ref.resolving");
            if (result.status === "work")
                return (
                    <>
                        {link.dataset.to ? t("act.ref.open") : t("act.ref.work")} <span className="iri">{result.iri}</span>
                    </>
                );
            if (result.status === "ambiguous") return <>{t("act.ref.ambiguous", { count: result.count })} {name}</>;
            if (result.status === "unsearchable") return <>{t("act.ref.unsearchable")} {name}</>;
            return <>{t("act.ref.none")} {name}</>;
        },
        [t],
    );

    // One delegated listener for the document's controls: references resolve on hover, focus or
    // click (a click follows a resolved link), copy-link buttons copy their article's address.
    useEffect(() => {
        const container = document_.current;
        if (!container) return;
        const reference = (event: Event) => (event.target as HTMLElement).closest<HTMLElement>("a.akn-ref[data-ref]");
        const show = async (event: Event) => {
            const link = reference(event);
            if (!link) return;
            const rect = link.getBoundingClientRect();
            setTip({ rect, content: explain(link, link.dataset.resolution ? (JSON.parse(link.dataset.resolution) as Resolution) : null) });
            const result = await settle(link);
            setTip((current) => (current && current.rect === rect ? { rect, content: explain(link, result) } : current));
        };
        const hide = (event: Event) => reference(event) && setTip(null);
        const click = async (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            const button = target.closest<HTMLElement>("button.act-anchor");
            if (button?.dataset.anchor && hosted) {
                const heading = prepared.headings.find((entry) => entry.id === button.dataset.anchor);
                host.current?.onAnchor?.(button.dataset.anchor, heading?.num || heading?.title || button.dataset.anchor);
                return;
            }
            if (button?.dataset.anchor) {
                const url = new URL(window.location.href);
                url.hash = button.dataset.anchor;
                window.history.replaceState(window.history.state, "", url);
                void navigator.clipboard?.writeText(url.toString());
                void message.success(t("act.linkCopied"));
                return;
            }
            const link = reference(event);
            if (!link) return;
            event.preventDefault();
            await show(event);
            const to = link.dataset.to;
            if (to) {
                setTip(null);
                const result = link.dataset.resolution ? (JSON.parse(link.dataset.resolution) as Resolution) : null;
                const open = host.current?.onText;
                if (open && result?.status === "work" && result.text) open(result.text);
                else navigate(to);
            }
        };
        const key = (event: KeyboardEvent) => {
            if (event.key === "Enter" && reference(event)) void click(event as unknown as MouseEvent);
        };
        container.addEventListener("mouseover", show);
        container.addEventListener("focusin", show);
        container.addEventListener("mouseout", hide);
        container.addEventListener("focusout", hide);
        container.addEventListener("click", click);
        container.addEventListener("keydown", key);
        // The tip is placed where the reference was when shown: any scroll (the page's, or a pane's)
        // moves the reference from under it, and no mouseout follows — so it leaves.
        const away = () => setTip(null);
        window.addEventListener("scroll", away, { capture: true, passive: true });
        return () => {
            window.removeEventListener("scroll", away, { capture: true });
            container.removeEventListener("mouseover", show);
            container.removeEventListener("focusin", show);
            container.removeEventListener("mouseout", hide);
            container.removeEventListener("focusout", hide);
            container.removeEventListener("click", click);
            container.removeEventListener("keydown", key);
        };
    }, [explain, navigate, settle, t, hosted, prepared]);

    const go = (id: string) => {
        setOpen(false);
        // The drawer takes a moment to leave: the jump waits for the page to be scrollable again.
        window.setTimeout(() => {
            if (hosted) {
                within(document_.current, id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                return;
            }
            const url = new URL(window.location.href);
            url.hash = id;
            window.history.replaceState(window.history.state, "", url);
            anchor(id)?.scrollIntoView({ behavior: "smooth" });
        }, 50);
    };

    const contents = prepared.headings.length > 0 ? <Contents headings={prepared.headings} active={active} onGo={go} /> : null;

    return (
        <div ref={box} className="flex flex-col gap-4 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
                {meta && (
                    <>
                        <Tooltip title={t("act.gate.explains")}>
                            <Tag color={meta.valid ? "green" : "red"} className="me-0">
                                {meta.valid ? t("act.gate.valid") : t("act.gate.invalid")}
                            </Tag>
                        </Tooltip>
                        <Tag className="me-0">
                            {t("act.gate.fidelity")}: {meta.fidelity}%
                        </Tag>
                        <Tag className="me-0">
                            {t("act.gate.precision")}: {meta.precision}%
                        </Tag>
                        <Typography.Text type="secondary">{t("act.gate.source", { source: meta.source })}</Typography.Text>
                    </>
                )}
                <Space wrap className="ms-auto">
                    {contents && !wide && <Button onClick={() => setOpen(true)}>{t("act.contents")}</Button>}
                    {!hosted && (
                        <Button
                            onClick={() => {
                                void navigator.clipboard.writeText(window.location.href);
                                void message.success(t("act.linkCopied"));
                            }}
                        >
                            {t("act.share")}
                        </Button>
                    )}
                    {links && (
                        <>
                            <Button href={links.xml} target="_blank" rel="noopener noreferrer" download>
                                {t("act.downloadXml")}
                            </Button>
                            <Button href={links.html} target="_blank" rel="noopener noreferrer">
                                {t("act.downloadHtml")}
                            </Button>
                        </>
                    )}
                    {toolbar}
                </Space>
            </div>
            <div className={wide && contents ? "act-layout" : undefined}>
                {wide && contents && (
                    <aside className="act-contents" dir={direction} lang={language}>
                        <Typography.Text strong>{t("act.contents")}</Typography.Text>
                        {contents}
                    </aside>
                )}
                <div ref={document_} className="law act-doc" dir={direction} lang={language}>
                    <la-akoma-ntoso dangerouslySetInnerHTML={{ __html: prepared.html }} />
                </div>
            </div>
            <Drawer
                open={open && !wide}
                onClose={() => setOpen(false)}
                title={t("act.contents")}
                placement={direction === "rtl" ? "right" : "left"}
                size="min(22rem, 88vw)"
                styles={{ body: { padding: 8 } }}
            >
                <div dir={direction} lang={language}>
                    {contents}
                </div>
            </Drawer>
            {tip && (
                <Tooltip open placement="top" title={<div className="act-tip">{tip.content}</div>} destroyOnHidden>
                    <span
                        aria-hidden
                        style={{ position: "fixed", left: tip.rect.left, top: tip.rect.top, width: tip.rect.width, height: tip.rect.height, pointerEvents: "none" }}
                    />
                </Tooltip>
            )}
        </div>
    );
}

// The act of a text of the gazette, fetched as html from the API.
export default function Act(properties: {
    language: string;
    number: string;
    position: string | number;
    meta: ActMeta;
    textHref?: (text: TextAddress) => string;
    embedded?: Embedding;
    toolbar?: ReactNode;
}) {
    const { t } = useTranslation();
    const { language, number, position, meta, textHref, embedded, toolbar } = properties;
    const suffix = actSuffix(language, number, position);

    const html = useQuery({
        queryKey: ["act", language, number, String(position), "html"],
        queryFn: async (): Promise<string> => {
            const response = await fetch(new URL(`/akns/${suffix}/akn.html`, API));
            if (!response.ok) throw new Error(t("act.loadFailed", { status: response.status }));
            return response.text();
        },
        staleTime: 60 * 60 * 1000,
        retry: false,
    });

    if (html.isPending)
        return (
            <Space className="my-8">
                <Spin />
            </Space>
        );
    if (html.isError) return <Alert type="error" showIcon message={html.error.message} />;

    return (
        <ActReader
            html={html.data}
            language={language}
            meta={meta}
            textHref={textHref ?? ((text) => `/explorer/${text.language}/${encodeURIComponent(text.issue)}/${encodeURIComponent(text.position)}`)}
            links={{ xml: new URL(`/akns/${suffix}/xml`, API).toString(), html: new URL(`/akns/${suffix}/akn.html`, API).toString() }}
            embedded={embedded}
            toolbar={toolbar}
        />
    );
}
