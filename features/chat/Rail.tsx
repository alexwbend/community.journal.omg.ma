import { DownOutlined, EllipsisOutlined, FolderOpenOutlined, FolderOutlined, PlusOutlined, PushpinOutlined, RightOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Button, Dropdown, Spin, Tooltip } from "antd";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { type Dossier, type Pin, listConversations } from "./history";
import { sourceName } from "./workbench";

// The rail: the professional's dossiers, each with what it holds nested under it - its
// conversations, and the sources pinned to it. A dossier is the workbench's first-class thing,
// so it is a row of its own, never a choice in a list: entering one is a click on its name, and
// a conversation is found under the matter it belongs to. The conversations outside any dossier
// sit in a group of their own, last. A group's conversations are read when it is first opened.

const NONE = "none";

interface Actions {
    // Enter a dossier (null: outside any) on a fresh thread.
    onEnter: (dossier: string | null) => void;
    // Open a conversation, entering its dossier if it is not the one in front.
    onConversation: (dossier: string | null, conversation: string) => void;
    onMove: (conversation: string, to: string | null) => void;
    onRemove: (conversation: string) => void;
}

function Group({
    id,
    title,
    count,
    here,
    current,
    open,
    onToggle,
    word,
    dossiers,
    actions,
    manage,
    children,
}: {
    // The dossier's id; null for the conversations outside any.
    id: string | null;
    title: string;
    count?: number;
    // Whether this is the dossier in front.
    here: boolean;
    current: string | undefined;
    open: boolean;
    onToggle: () => void;
    word: () => Promise<string>;
    dossiers: Dossier[];
    actions: Actions;
    // The dossier's own menu (rename, delete); none for the group outside any.
    manage?: ReactNode;
    // What else the dossier holds, shown under its conversations (its pinned sources).
    children?: ReactNode;
}) {
    const { t } = useTranslation();
    const conversations = useQuery({
        queryKey: ["chat", "conversations", id ?? NONE],
        queryFn: async () => listConversations(await word(), id),
        enabled: open,
    });
    const total = conversations.data?.length ?? count;
    const elsewhere = dossiers.filter((entry) => entry.id !== id);

    return (
        <li className="flex flex-col">
            <div className={`group flex items-center gap-1 rounded-md pe-1 ${here ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--sunken)]"}`}>
                <Button
                    size="small"
                    type="text"
                    className="shrink-0 !w-6 !text-[var(--muted)]"
                    icon={open ? <DownOutlined className="text-[10px]" /> : <RightOutlined className="text-[10px] rtl:-scale-x-100" />}
                    onClick={onToggle}
                    aria-expanded={open}
                    aria-label={t(open ? "chat.dossier.collapse" : "chat.dossier.expand")}
                />
                <button
                    type="button"
                    className={`grow min-w-0 flex items-center gap-2 py-1.5 text-start bg-transparent border-0 p-0 cursor-pointer text-inherit ${here ? "font-semibold" : "font-medium"}`}
                    aria-current={here ? "true" : undefined}
                    onClick={() => actions.onEnter(id)}
                >
                    {id !== null && (here || open ? <FolderOpenOutlined className="shrink-0 text-[var(--accent)]" /> : <FolderOutlined className="shrink-0 text-[var(--muted)]" />)}
                    <span dir="auto" className="truncate text-sm">
                        {title}
                    </span>
                    {total !== undefined && <span className="shrink-0 text-xs font-normal text-[var(--muted)]">{total}</span>}
                </button>
                {manage}
            </div>
            {open && (
                <div className="ms-3 ps-3 border-s border-[var(--line)] flex flex-col gap-0.5 py-1">
                    <button
                        type="button"
                        className="flex items-center gap-2 px-2 py-1 rounded-md text-start text-sm text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:bg-[var(--sunken)]"
                        onClick={() => actions.onEnter(id)}
                    >
                        <PlusOutlined className="text-xs" />
                        {t("chat.newChat")}
                    </button>
                    {conversations.isPending ? (
                        <Spin size="small" className="self-start mx-2 my-1" />
                    ) : conversations.isError ? (
                        <p className="text-xs text-[var(--fail)] px-2 m-0">{t("chat.loadFailed")}</p>
                    ) : conversations.data.length === 0 ? (
                        <p className="text-xs text-[var(--muted)] px-2 py-1 m-0">{t("chat.dossier.empty")}</p>
                    ) : (
                        <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
                            {conversations.data.map((conversation) => {
                                const active = here && conversation.id === current;
                                return (
                                    <li key={conversation.id} className={`group/row flex items-center rounded-md pe-1 ${active ? "bg-[var(--sunken)]" : "hover:bg-[var(--sunken)]"}`}>
                                        <button
                                            type="button"
                                            dir="auto"
                                            className={`grow min-w-0 truncate px-2 py-1 text-start text-sm bg-transparent border-0 cursor-pointer text-inherit ${active ? "font-medium" : ""}`}
                                            aria-current={active ? "true" : undefined}
                                            title={conversation.attributes.title}
                                            onClick={() => actions.onConversation(id, conversation.id)}
                                        >
                                            {conversation.attributes.title}
                                        </button>
                                        <Dropdown
                                            trigger={["click"]}
                                            menu={{
                                                items: [
                                                    ...(elsewhere.length || id !== null
                                                        ? [
                                                              {
                                                                  key: "move",
                                                                  label: t("chat.dossier.move"),
                                                                  children: [
                                                                      ...elsewhere.map((entry) => ({ key: `move:${entry.id}`, label: <span dir="auto">{entry.attributes.title}</span> })),
                                                                      ...(id !== null ? [{ key: `move:${NONE}`, label: t("chat.dossier.outside") }] : []),
                                                                  ],
                                                              },
                                                          ]
                                                        : []),
                                                    { key: "delete", label: t("chat.delete"), danger: true },
                                                ],
                                                onClick: ({ key }) => {
                                                    if (key === "delete") actions.onRemove(conversation.id);
                                                    else if (key.startsWith("move:")) actions.onMove(conversation.id, key.slice(5) === NONE ? null : key.slice(5));
                                                },
                                            }}
                                        >
                                            <Button
                                                size="small"
                                                type="text"
                                                className="shrink-0 opacity-0 group-hover/row:opacity-100 focus:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-60"
                                                icon={<EllipsisOutlined />}
                                                aria-label={t("chat.conversation.manage")}
                                            />
                                        </Dropdown>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {children}
                </div>
            )}
        </li>
    );
}

// The sources pinned to the dossier in front: each opens in the reader, and can be unpinned.
function Pins({ sources, onOpen, onUnpin }: { sources: Pin[]; onOpen: (source: Pin) => void; onUnpin: (pin: string) => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-0.5 mt-1 pt-1.5 border-t border-dashed border-[var(--line)]">
            <span className="px-2 text-[11px] uppercase tracking-wide text-[var(--muted)]">
                {t("chat.dossier.sources")} ({sources.length})
            </span>
            {sources.length === 0 ? (
                <p className="text-xs text-[var(--muted)] px-2 py-1 m-0">{t("chat.dossier.noSources")}</p>
            ) : (
                <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
                    {sources.map((source) => (
                        <li key={source.id} className="group/row flex items-start rounded-md pe-1 hover:bg-[var(--sunken)]">
                            <button
                                type="button"
                                dir="auto"
                                className="grow min-w-0 flex items-start gap-2 px-2 py-1 text-start text-sm bg-transparent border-0 cursor-pointer text-inherit"
                                onClick={() => onOpen(source)}
                            >
                                <PushpinOutlined className="shrink-0 mt-1 text-xs text-[var(--muted)]" />
                                <span className="line-clamp-2">{sourceName(source, t("chat.untitled"))}</span>
                            </button>
                            <Tooltip title={t("chat.dossier.unpin")}>
                                <Button
                                    size="small"
                                    type="text"
                                    className="shrink-0 opacity-0 group-hover/row:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-60"
                                    onClick={() => onUnpin(source.id)}
                                    aria-label={t("chat.dossier.unpin")}
                                >
                                    ×
                                </Button>
                            </Tooltip>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export default function Rail({
    dossiers,
    loading,
    failed,
    place,
    current,
    word,
    onNew,
    onRename,
    onDelete,
    onOpenSource,
    onUnpin,
    ...actions
}: Actions & {
    dossiers: Dossier[] | undefined;
    loading: boolean;
    failed: boolean;
    // The dossier in front; null outside any.
    place: string | null;
    current: string | undefined;
    word: () => Promise<string>;
    onNew: () => void;
    onRename: (dossier: Dossier) => void;
    onDelete: (dossier: Dossier) => void;
    onOpenSource: (source: Pin) => void;
    onUnpin: (pin: string) => void;
}) {
    const { t } = useTranslation();
    // The groups showing what they hold. The one in front always does; the others as they were left.
    const [open, setOpen] = useState<Set<string>>(() => new Set([place ?? NONE]));
    useEffect(() => {
        setOpen((now) => (now.has(place ?? NONE) ? now : new Set([...now, place ?? NONE])));
    }, [place]);
    const toggle = (key: string) =>
        setOpen((now) => {
            const next = new Set(now);
            if (!next.delete(key)) next.add(key);
            return next;
        });
    const all = dossiers ?? [];

    return (
        <nav className="h-full min-h-0 flex flex-col" aria-label={t("chat.dossier.heading")}>
            <div className="shrink-0 flex items-center justify-between gap-2 ps-4 pe-2 pt-3 pb-2">
                <span className="text-xs uppercase tracking-wide text-[var(--muted)]">{t("chat.dossier.heading")}</span>
                <Tooltip title={t("chat.dossier.new")}>
                    <Button size="small" type="text" icon={<PlusOutlined />} onClick={onNew} aria-label={t("chat.dossier.new")} />
                </Tooltip>
            </div>
            <div className="grow min-h-0 overflow-y-auto px-2 pb-3">
                {failed ? (
                    <p className="text-xs text-[var(--fail)] px-2 m-0">{t("chat.dossier.loadFailed")}</p>
                ) : loading ? (
                    <Spin size="small" className="mx-2 my-1" />
                ) : (
                    <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
                        {all.length === 0 && (
                            <li className="px-2 pb-2 flex flex-col items-start gap-2">
                                <p className="text-xs text-[var(--muted)] m-0">{t("chat.dossier.none")}</p>
                                <Button size="small" icon={<PlusOutlined />} onClick={onNew}>
                                    {t("chat.dossier.new")}
                                </Button>
                            </li>
                        )}
                        {all.map((dossier) => {
                            const here = dossier.id === place;
                            return (
                                <Group
                                    key={dossier.id}
                                    id={dossier.id}
                                    title={dossier.attributes.title}
                                    count={dossier.attributes.conversations}
                                    here={here}
                                    current={current}
                                    open={open.has(dossier.id)}
                                    onToggle={() => toggle(dossier.id)}
                                    word={word}
                                    dossiers={all}
                                    actions={actions}
                                    manage={
                                        <Dropdown
                                            trigger={["click"]}
                                            menu={{
                                                items: [
                                                    { key: "rename", label: t("chat.dossier.rename") },
                                                    { key: "delete", label: t("chat.dossier.delete"), danger: true },
                                                ],
                                                onClick: ({ key }) => (key === "rename" ? onRename(dossier) : onDelete(dossier)),
                                            }}
                                        >
                                            <Button
                                                size="small"
                                                type="text"
                                                className="shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-60"
                                                icon={<EllipsisOutlined />}
                                                aria-label={t("chat.dossier.manage")}
                                            />
                                        </Dropdown>
                                    }
                                >
                                    {here && <Pins sources={dossier.attributes.sources} onOpen={onOpenSource} onUnpin={onUnpin} />}
                                </Group>
                            );
                        })}
                        <li aria-hidden className="my-1.5 mx-2 border-t border-[var(--line)]" />
                        <Group
                            id={null}
                            title={t("chat.dossier.outside")}
                            here={place === null}
                            current={current}
                            open={open.has(NONE)}
                            onToggle={() => toggle(NONE)}
                            word={word}
                            dossiers={all}
                            actions={actions}
                        />
                    </ul>
                )}
            </div>
        </nav>
    );
}
