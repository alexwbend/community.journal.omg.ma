import { EllipsisOutlined, MenuOutlined, PushpinOutlined, ReadOutlined, SearchOutlined } from "@ant-design/icons";
import { Bubble, Conversations } from "@ant-design/x";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Drawer, Dropdown, Grid, Input, Modal, Select, Spin, Splitter, Tooltip, message } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import PageHeader from "../../components/PageHeader";
import TopBar from "../../components/shell/TopBar";
import type { Block } from "../../services/chat/blocks";
import { SOURCES_MAX, scopeMode, scoped, sourceKey } from "../../services/chat/scope";
import type { Hints, Source } from "../../services/chat/scope";
import { useFormat } from "../../services/i18n/format";
import { useSession } from "../../services/identity";
import Layout from "../site/Layout";
import Blocks, { Open } from "./Blocks";
import Composer from "./Composer";
import Palette, { type Command } from "./Palette";
import Pane, { type Tab } from "./Pane";
import Picker from "./Picker";
import {
    type Citation,
    type Dossier,
    ask as askEngine,
    createConversation,
    createDossier,
    deleteConversation,
    deleteDossier,
    listConversations,
    listDossiers,
    moveConversation,
    pinSource,
    readConversation,
    unpinSource,
    updateDossier,
} from "./history";
import { asTarget, sourceName, targetKey, type Target } from "./workbench";

// The professional's workbench over the corpus. The engine composes every answer server-side -
// confined to what the corpus holds, cited back to it, streamed delta by delta (resources/chat.ts
// and services/chat) - and the window is where the work around an answer happens:
//
// - a dossier is one matter and the unit of isolation: its conversations, the sources pinned to
//   it, the hints its questions stand under, and the reader tabs left open in it. Switching
//   dossier switches all of it; nothing of one shows in another;
// - the thread, in the middle, reads the answer's blocks (services/chat/blocks.ts);
// - the reader pane, beside it, opens whatever an answer points at - at the article it cited -
//   and drills from there (features/chat/Pane.tsx);
// - the composer carries the references and hints a question is asked under
//   (services/chat/scope.ts): what is shown is what is sent, and the answer says it back;
// - the palette (⌘K) reaches all of it from the keyboard.
//
// The membership is proven at the door - the professional's role on a verified token - exactly
// as identity's record and openapi.yaml say.

interface Message {
    key: string;
    role: "user" | "assistant";
    text: string;
    blocks: Block[];
    citations: Citation[];
    streaming: boolean;
}

// The reader's state in one dossier: its tabs, the one in front, and whether the pane shows.
interface Reading {
    tabs: Tab[];
    active?: string;
    shown: boolean;
}

const NONE = "none";
const CLOSED: Reading = { tabs: [], shown: false };

export default function Chat() {
    const { t } = useTranslation();
    const format = useFormat();
    const screens = Grid.useBreakpoint();
    const { client, checking, signedIn, professional } = useSession();
    const navigation = useQueryClient();
    const [modal, modalHolder] = Modal.useModal();
    const [parameters, setParameters] = useSearchParams();
    // The dossier in front is part of the address: a matter can be bookmarked, and come back to.
    const dossierId = parameters.get("dossier");
    const place = dossierId ?? NONE;

    const [messages, setMessages] = useState<Message[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    // No current conversation: the thread starts fresh, and the first question creates one.
    const [current, setCurrent] = useState<string | undefined>(undefined);
    // What the next question is asked under.
    const [references, setReferences] = useState<Source[]>([]);
    const [hints, setHints] = useState<Hints>({});
    const [readings, setReadings] = useState<Record<string, Reading>>({});
    const [picking, setPicking] = useState(false);
    const [palette, setPalette] = useState(false);
    const [rail, setRail] = useState(false);
    const [naming, setNaming] = useState<{ id?: string; title: string } | null>(null);
    // The keys of the exchanges this window made: counted across renders, so the second answer
    // of a session never shares a key with - and never writes into - the first.
    const local = useRef(0);
    const opened = useRef(0);
    // The same word as `busy`, readable inside a callback made before it changed.
    const answering = useRef(false);
    // The dossier whose sources and hints the composer last took.
    const applied = useRef<string | undefined>(undefined);

    // The session's word: the access token, refreshed when it is about to age out. History rides
    // on it; the api names the account from it.
    const word = useCallback(async (): Promise<string> => {
        await client.updateToken(30);
        return client.token ?? "";
    }, [client]);

    const allowed = signedIn && professional;
    const dossiers = useQuery({
        queryKey: ["chat", "dossiers"],
        queryFn: async () => listDossiers(await word()),
        enabled: allowed,
    });
    const conversations = useQuery({
        queryKey: ["chat", "conversations", place],
        queryFn: async () => listConversations(await word(), dossierId),
        enabled: allowed,
    });
    const dossier = dossiers.data?.find((entry) => entry.id === dossierId) ?? null;

    const go = useCallback((id: string | null) => setParameters(id ? { dossier: id } : {}), [setParameters]);
    const keep = (changed: Dossier) => navigation.setQueryData<Dossier[]>(["chat", "dossiers"], (entries) => (entries ?? []).map((entry) => (entry.id === changed.id ? changed : entry)));
    const complain = (error: unknown) => void message.error(error instanceof Error ? error.message : String(error));

    // Entering a dossier - or leaving them all - is a change of context: a fresh thread, and the
    // composer takes the dossier's pinned sources and standing hints. A dossier the address
    // names and the account does not have is no dossier.
    useEffect(() => {
        if (dossierId && !dossiers.isSuccess) return;
        if (dossierId && !dossier) {
            go(null);
            return;
        }
        if (applied.current === place) return;
        applied.current = place;
        setCurrent(undefined);
        setMessages([]);
        setReferences(dossier ? dossier.attributes.sources.map(({ id: _, ...source }) => source) : []);
        setHints(dossier?.attributes.hints ?? {});
    }, [place, dossierId, dossier, dossiers.isSuccess, go]);

    // ⌘K / Ctrl+K: the palette.
    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setPalette((open) => !open);
            }
        };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, []);

    // --- the reader pane -------------------------------------------------------------------

    const reading = readings[place] ?? CLOSED;
    const read = useCallback((change: (now: Reading) => Reading) => setReadings((all) => ({ ...all, [place]: change(all[place] ?? CLOSED) })), [place]);

    // Open a place of the corpus in the reader: its tab if it has one, a new one if not, and in
    // front either way - at the element asked for, in the view asked for.
    const openTarget = useCallback(
        (target: Target) => {
            setRail(false);
            read((now) => {
                const key = targetKey(target);
                const existing = now.tabs.find((tab) => tab.key === key);
                const tab: Tab = {
                    language: target.language,
                    issue: target.issue,
                    position: target.position,
                    key,
                    nonce: ++opened.current,
                    title: target.title ?? existing?.title ?? null,
                    eId: target.eId,
                    view: target.view ?? (target.eId ? "act" : existing?.view),
                };
                return { tabs: existing ? now.tabs.map((entry) => (entry.key === key ? tab : entry)) : [...now.tabs, tab], active: key, shown: true };
            });
        },
        [read],
    );
    const nameTab = useCallback((key: string, title: string) => read((now) => ({ ...now, tabs: now.tabs.map((tab) => (tab.key === key ? { ...tab, title } : tab)) })), [read]);
    const closeTab = (key: string) =>
        read((now) => {
            const tabs = now.tabs.filter((tab) => tab.key !== key);
            return { tabs, active: now.active === key ? tabs[tabs.length - 1]?.key : now.active, shown: now.shown && tabs.length > 0 };
        });

    // --- references and pins ---------------------------------------------------------------

    function refer(source: Source) {
        if (references.some((entry) => sourceKey(entry) === sourceKey(source))) return void message.info(t("chat.reference.already"));
        if (references.length >= SOURCES_MAX) return void message.warning(t("chat.reference.full", { count: SOURCES_MAX }));
        setReferences([...references, source]);
        void message.success(t("chat.reference.added"));
    }

    async function pin(source: Source) {
        if (!dossier) return;
        try {
            const changed = await pinSource(await word(), dossier.id, source);
            keep(changed);
            // What is pinned to the dossier is asked against, from now on.
            const pinned = changed.attributes.sources.find((entry) => sourceKey(entry) === sourceKey(source));
            if (pinned && !references.some((entry) => sourceKey(entry) === sourceKey(pinned)) && references.length < SOURCES_MAX) {
                const { id: _, ...described } = pinned;
                setReferences([...references, described]);
            }
            void message.success(t("chat.dossier.pinned"));
        } catch (error) {
            complain(error);
        }
    }

    async function unpin(id: string) {
        if (!dossier) return;
        const gone = dossier.attributes.sources.find((entry) => entry.id === id);
        try {
            keep(await unpinSource(await word(), dossier.id, id));
            if (gone) setReferences((entries) => entries.filter((entry) => sourceKey(entry) !== sourceKey(gone)));
        } catch (error) {
            complain(error);
        }
    }

    async function standing() {
        if (!dossier) return;
        try {
            keep(await updateDossier(await word(), dossier.id, { hints }));
            void message.success(t("chat.hints.standingSaved"));
        } catch (error) {
            complain(error);
        }
    }

    // --- the thread ------------------------------------------------------------------------

    const next = () => `local-${++local.current}`;
    const settle = () => {
        answering.current = false;
        setBusy(false);
    };
    const edit = (key: string, changed: Partial<Message>) => setMessages((entries) => entries.map((entry) => (entry.key === key ? { ...entry, ...changed } : entry)));
    const fresh = () => {
        setCurrent(undefined);
        setMessages([]);
        setRail(false);
    };

    // Ask, and the engine answers as it composes: the deltas grow the streaming message, the
    // blocks arrive as they are decided, and the end carries the answer whole. The conversation
    // this exchange belongs to - and the scope it is asked under - are captured now: the thread
    // may be switched while an answer composes itself, and the exchange must not follow.
    async function ask(question: string) {
        // One question at a time: a chip clicked while an answer composes waits its turn.
        if (answering.current) return;
        answering.current = true;
        setBusy(true);
        const asked = next();
        const answer = next();
        const scope = { references, hints };
        const framed: Block[] = scoped(references, hints) ? [{ kind: "text", text: question }, { kind: "scope", mode: scopeMode(references, hints), sources: references, hints }] : [];
        setMessages((entries) => [
            ...entries,
            { key: asked, role: "user", text: question, blocks: framed, citations: [], streaming: false },
            { key: answer, role: "assistant", text: "", blocks: [], citations: [], streaming: true },
        ]);

        try {
            const where = current ?? (await createConversation(await word(), question.slice(0, 80), dossierId));
            if (current === undefined) {
                setCurrent(where);
                void navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
            }
            await stream(answer, where, question, scope);
        } catch (error) {
            fail(answer, error instanceof Error ? error.message : String(error));
            settle();
        }
    }

    // A failure joins whatever the answer already showed, as a block of its own: a bubble that
    // has blocks renders them, so words left only in `text` would never be seen.
    const fail = (key: string, words: string) =>
        setMessages((entries) =>
            entries.map((entry) =>
                entry.key === key ? { ...entry, text: entry.text ? `${entry.text}\n\n${words}` : words, blocks: [...entry.blocks, { kind: "error", text: words }], streaming: false } : entry,
            ),
        );

    // The read of the engine's stream. The text and blocks accumulate in this scope - the state
    // inside a callback would still see the messages as they were when the callback was made -
    // and land whole in the bubble; the end names the citations, or the failure of composing.
    async function stream(answer: string, where: string, question: string, scope: { references: Source[]; hints: Hints }) {
        let text = "";
        let finished = false;
        const blocks: Block[] = [];
        await askEngine(await word(), where, question, scope, (event) => {
            if ("text" in event) {
                text += event.text;
                const last = blocks[blocks.length - 1];
                // Deltas are model prose: markdown from the first word, as the whole block will be.
                if (last?.kind === "text") blocks[blocks.length - 1] = { ...last, text };
                else blocks.push({ kind: "text", text, markdown: true });
                edit(answer, { text, blocks: [...blocks] });
            } else if ("block" in event) {
                blocks.push(event.block);
                edit(answer, { blocks: [...blocks] });
            } else if ("done" in event) {
                // The answer whole, as it was kept; a block that arrives after it (the suggestions)
                // joins these.
                if (event.done.blocks) blocks.splice(0, blocks.length, ...event.done.blocks);
                edit(answer, { blocks: [...blocks], citations: event.done.citations, streaming: false });
                finished = true;
                settle();
                void navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
            } else if ("failed" in event) {
                fail(answer, event.failed);
                finished = true;
                settle();
            }
        });
        // A stream that closed without saying how it ended did not end well.
        if (!finished) throw new Error(t("chat.interrupted"));
    }

    async function open(id: string) {
        setCurrent(id);
        setRail(false);
        try {
            const history = await readConversation(await word(), id);
            setMessages(history.messages.map((spoken) => ({ key: spoken.id, role: spoken.role, text: spoken.text, blocks: spoken.blocks, citations: spoken.citations, streaming: false })));
        } catch (error) {
            complain(error);
        }
    }

    function remove(id: string) {
        modal.confirm({
            title: t("chat.deleteConfirm"),
            okText: t("chat.delete"),
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    await deleteConversation(await word(), id);
                    if (current === id) fresh();
                    void navigation.invalidateQueries({ queryKey: ["chat"] });
                } catch (error) {
                    complain(error);
                }
            },
        });
    }

    // A conversation filed: into a dossier, or out of any. It leaves the list it was in.
    async function move(id: string, to: string | null) {
        try {
            await moveConversation(await word(), id, to);
            if (current === id) fresh();
            void navigation.invalidateQueries({ queryKey: ["chat"] });
        } catch (error) {
            complain(error);
        }
    }

    // --- dossiers --------------------------------------------------------------------------

    async function name() {
        if (!naming) return;
        const title = naming.title.trim();
        if (!title) return;
        try {
            if (naming.id) keep(await updateDossier(await word(), naming.id, { title }));
            else {
                const created = await createDossier(await word(), title);
                navigation.setQueryData<Dossier[]>(["chat", "dossiers"], (entries) => [created, ...(entries ?? [])]);
                go(created.id);
            }
            setNaming(null);
        } catch (error) {
            complain(error);
        }
    }

    function close(entry: Dossier) {
        modal.confirm({
            title: t("chat.dossier.deleteConfirm", { title: entry.attributes.title }),
            content: t("chat.dossier.deleteDetail", { count: entry.attributes.conversations }),
            okText: t("chat.delete"),
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    await deleteDossier(await word(), entry.id);
                    setReadings(({ [entry.id]: _, ...rest }) => rest);
                    if (dossierId === entry.id) go(null);
                    void navigation.invalidateQueries({ queryKey: ["chat"] });
                } catch (error) {
                    complain(error);
                }
            },
        });
    }

    // --- the palette's commands ------------------------------------------------------------

    const commands = useMemo((): Command[] => {
        const action = t("chat.palette.action");
        return [
            { key: "new", group: action, label: t("chat.newChat"), run: fresh },
            { key: "reference", group: action, label: t("chat.picker.open"), run: () => setPicking(true) },
            { key: "dossier", group: action, label: t("chat.dossier.new"), run: () => setNaming({ title: "" }) },
            ...(reading.tabs.length ? [{ key: "pane", group: action, label: t(reading.shown ? "chat.pane.hide" : "chat.pane.show"), run: () => read((now) => ({ ...now, shown: !now.shown })) }] : []),
            ...(dossierId ? [{ key: "dossier:none", group: t("chat.dossier.label"), label: t("chat.dossier.unfiled"), run: () => go(null) }] : []),
            ...(dossiers.data ?? [])
                .filter((entry) => entry.id !== dossierId)
                .map((entry) => ({ key: `dossier:${entry.id}`, group: t("chat.dossier.label"), label: entry.attributes.title, run: () => go(entry.id) })),
            ...(conversations.data ?? [])
                .filter((entry) => entry.id !== current)
                .map((entry) => ({ key: `conversation:${entry.id}`, group: t("chat.palette.conversation"), label: entry.attributes.title, run: () => void open(entry.id) })),
            ...reading.tabs.map((tab) => ({
                key: `tab:${tab.key}`,
                group: t("chat.palette.tab"),
                label: tab.title ?? `${tab.issue} · ${tab.position}`,
                run: () => read((now) => ({ ...now, active: tab.key, shown: true })),
            })),
        ];
        // The handlers close over state the listed values already cover.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [t, reading, dossierId, dossiers.data, conversations.data, current, go, read]);

    // --- the door --------------------------------------------------------------------------

    // The session check has not finished: nothing to say yet, not even a locked door.
    if (checking) {
        return (
            <Layout>
                <div className="grow flex items-center justify-center">
                    <Spin />
                </div>
            </Layout>
        );
    }

    if (!signedIn || !professional) {
        return (
            <Layout>
                <section className="flex flex-col gap-6 max-w-3xl">
                    <PageHeader size="hero" title={t("chat.heading")} description={t(signedIn ? "chat.notProfessional" : "chat.locked")} />
                    <div>
                        {!signedIn ? (
                            <Button type="primary" onClick={() => client.login({ redirectUri: window.location.origin + "/chat" })}>
                                {t("common.signIn")}
                            </Button>
                        ) : (
                            <Button onClick={() => client.logout({ redirectUri: window.location.href })}>{t("backoffice.guard.switch")}</Button>
                        )}
                    </div>
                </section>
            </Layout>
        );
    }

    // --- the workbench ---------------------------------------------------------------------

    const items = messages.map((entry, index) => ({
        key: entry.key,
        role: entry.role,
        content: (
            <div className="flex flex-col gap-3">
                {entry.blocks.length > 0 ? (
                    <Blocks blocks={entry.blocks} onAsk={(question) => void ask(question)} onFill={setDraft} onOpen={openTarget} latest={index === messages.length - 1} scope={entry.key} busy={busy} />
                ) : entry.streaming && !entry.text ? (
                    <Spin size="small" />
                ) : (
                    <p dir="auto" className="whitespace-pre-wrap leading-relaxed m-0">
                        {entry.text}
                    </p>
                )}
                {/* A citation, for messages stored before blocks: the entry the answer stood on. */}
                {!entry.streaming && entry.blocks.length === 0 && entry.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {entry.citations.map((cited, position) => (
                            <Open key={position} target={{ language: cited.language, issue: cited.issue, position: cited.position, title: cited.title }} onOpen={openTarget} className="!no-underline !text-inherit">
                                <div className="border border-[var(--line)] rounded px-3 py-2 max-w-xs">
                                    <div dir="auto" className="text-sm line-clamp-2">
                                        {cited.title ?? t("chat.untitled")}
                                    </div>
                                    <div dir="auto" className="text-xs text-[var(--muted)]">
                                        #{cited.issue} · {cited.position}
                                        {cited.date && <> · {format.day(cited.date)}</>}
                                    </div>
                                </div>
                            </Open>
                        ))}
                    </div>
                )}
            </div>
        ),
    }));

    const others = (dossiers.data ?? []).filter((entry) => entry.id !== dossierId);
    const side = (
        <div className="h-full min-h-0 flex flex-col gap-4 p-4">
            <div className="flex flex-col gap-1.5">
                <span className="text-xs uppercase tracking-wide text-[var(--muted)]">{t("chat.dossier.label")}</span>
                <div className="flex items-center gap-1">
                    <Select
                        className="grow min-w-0"
                        value={dossier?.id ?? NONE}
                        loading={dossiers.isPending}
                        onChange={(value) => go(value === NONE ? null : value)}
                        options={[{ value: NONE, label: t("chat.dossier.unfiled") }, ...(dossiers.data ?? []).map((entry) => ({ value: entry.id, label: entry.attributes.title }))]}
                    />
                    <Dropdown
                        trigger={["click"]}
                        menu={{
                            items: [
                                { key: "new", label: t("chat.dossier.new") },
                                ...(dossier
                                    ? [
                                          { key: "rename", label: t("chat.dossier.rename") },
                                          { key: "delete", label: t("chat.dossier.delete"), danger: true },
                                      ]
                                    : []),
                            ],
                            onClick: ({ key }) => {
                                if (key === "new") setNaming({ title: "" });
                                else if (key === "rename" && dossier) setNaming({ id: dossier.id, title: dossier.attributes.title });
                                else if (key === "delete" && dossier) close(dossier);
                            },
                        }}
                    >
                        <Button icon={<EllipsisOutlined />} aria-label={t("chat.dossier.manage")} />
                    </Dropdown>
                </div>
                {dossiers.isError && <p className="text-xs text-[var(--fail)] m-0">{t("chat.dossier.loadFailed")}</p>}
            </div>
            <Button onClick={fresh}>{t("chat.newChat")}</Button>
            <div className="grow min-h-0 overflow-y-auto -mx-2">
                {conversations.isError ? (
                    <p className="text-[var(--fail)] px-2">{t("chat.loadFailed")}</p>
                ) : conversations.data?.length === 0 ? (
                    <p className="text-sm text-[var(--muted)] px-2 m-0">{t("chat.dossier.empty")}</p>
                ) : (
                    <Conversations
                        items={(conversations.data ?? []).map((conversation) => ({
                            key: conversation.id,
                            label: <span dir="auto">{conversation.attributes.title}</span>,
                        }))}
                        activeKey={current}
                        onActiveChange={(key) => void open(key as string)}
                        menu={(conversation) => ({
                            items: [
                                ...(others.length || dossierId
                                    ? [
                                          {
                                              key: "move",
                                              label: t("chat.dossier.move"),
                                              children: [
                                                  ...(dossierId ? [{ key: `move:${NONE}`, label: t("chat.dossier.unfiled") }] : []),
                                                  ...others.map((entry) => ({ key: `move:${entry.id}`, label: entry.attributes.title })),
                                              ],
                                          },
                                      ]
                                    : []),
                                { key: "delete", label: t("chat.delete"), danger: true },
                            ],
                            onClick: ({ key, domEvent }) => {
                                domEvent.stopPropagation();
                                if (key === "delete") remove(conversation.key as string);
                                else if (key.startsWith("move:")) void move(conversation.key as string, key.slice(5) === NONE ? null : key.slice(5));
                            },
                        })}
                    />
                )}
            </div>
            {dossier && (
                <section className="shrink-0 max-h-[35%] min-h-0 flex flex-col gap-1.5 border-t border-[var(--line)] pt-3">
                    <span className="text-xs uppercase tracking-wide text-[var(--muted)]">
                        {t("chat.dossier.sources")} ({dossier.attributes.sources.length})
                    </span>
                    {dossier.attributes.sources.length === 0 ? (
                        <p className="text-xs text-[var(--muted)] m-0">{t("chat.dossier.noSources")}</p>
                    ) : (
                        <ul className="list-none p-0 m-0 flex flex-col gap-1 overflow-y-auto">
                            {dossier.attributes.sources.map((source) => (
                                <li key={source.id} className="flex items-start gap-1">
                                    <button
                                        type="button"
                                        dir="auto"
                                        className="grow min-w-0 text-start text-sm line-clamp-2 bg-transparent border-0 p-0 cursor-pointer text-inherit hover:text-[var(--accent)]"
                                        onClick={() => openTarget(asTarget(source))}
                                    >
                                        {sourceName(source, t("chat.untitled"))}
                                    </button>
                                    <Tooltip title={t("chat.dossier.unpin")}>
                                        <Button size="small" type="text" icon={<PushpinOutlined />} onClick={() => void unpin(source.id)} aria-label={t("chat.dossier.unpin")} />
                                    </Tooltip>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}
        </div>
    );

    const shown = reading.shown && reading.tabs.length > 0;
    const thread = (
        <div className="h-full min-h-0 min-w-0 flex flex-col">
            <div className="shrink-0 border-b border-[var(--line)] px-4 py-2 flex items-center gap-2">
                {!screens.md && <Button type="text" icon={<MenuOutlined />} onClick={() => setRail(true)} aria-label={t("chat.dossier.label")} />}
                <div className="grow min-w-0 truncate text-sm" dir="auto">
                    <span className="font-medium">{dossier?.attributes.title ?? t("chat.dossier.unfiled")}</span>
                    {current && <span className="text-[var(--muted)]"> / {conversations.data?.find((entry) => entry.id === current)?.attributes.title ?? ""}</span>}
                </div>
                <Tooltip title={t("chat.palette.help")}>
                    <Button size="small" icon={<SearchOutlined />} onClick={() => setPalette(true)}>
                        <kbd className="font-mono text-xs">{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
                    </Button>
                </Tooltip>
                {reading.tabs.length > 0 && (
                    <Button size="small" type={shown ? "primary" : "default"} ghost={shown} icon={<ReadOutlined />} onClick={() => read((now) => ({ ...now, shown: !now.shown }))}>
                        {reading.tabs.length}
                    </Button>
                )}
            </div>
            <div className="grow min-h-0 overflow-y-auto px-4 py-4">
                <div className="max-w-3xl mx-auto">
                    {messages.length === 0 ? (
                        <div className="flex flex-col gap-2 text-[var(--muted)]">
                            <p className="m-0">{t("chat.welcome")}</p>
                            <p className="m-0 text-sm">{t("chat.welcomeTips")}</p>
                        </div>
                    ) : (
                        <Bubble.List items={items} role={{ assistant: { placement: "start" }, user: { placement: "end" } }} />
                    )}
                </div>
            </div>
            <div className="shrink-0 px-4 pb-4">
                <div className="max-w-3xl mx-auto">
                    <Composer
                        draft={draft}
                        onDraft={setDraft}
                        busy={busy}
                        onSubmit={(question) => {
                            // A draft typed while an answer composes is kept, not dropped.
                            if (answering.current) return;
                            void ask(question);
                            setDraft("");
                        }}
                        references={references}
                        onReferences={setReferences}
                        hints={hints}
                        onHints={setHints}
                        onStanding={dossier ? () => void standing() : undefined}
                        onPicker={() => setPicking(true)}
                        onOpen={openTarget}
                    />
                </div>
            </div>
        </div>
    );

    const pane = (
        <Pane
            tabs={reading.tabs}
            active={reading.active}
            onActive={(key) => read((now) => ({ ...now, active: key }))}
            onClose={closeTab}
            onCloseAll={() => read((now) => ({ ...now, shown: false }))}
            onOpen={openTarget}
            onReference={refer}
            onPin={dossier ? (source) => void pin(source) : undefined}
            onTitle={nameTab}
        />
    );

    return (
        <div className="h-dvh flex flex-col">
            <TopBar />
            <div className="grow min-h-0 flex">
                {screens.md && <aside className="w-72 shrink-0 border-e border-[var(--line)] bg-[var(--surface)]">{side}</aside>}
                <main className="grow min-w-0 min-h-0">
                    {screens.lg && shown ? (
                        <Splitter className="h-full">
                            <Splitter.Panel min="30%">{thread}</Splitter.Panel>
                            <Splitter.Panel defaultSize="50%" min="25%" max="70%">
                                <div className="h-full border-s border-[var(--line)]">{pane}</div>
                            </Splitter.Panel>
                        </Splitter>
                    ) : (
                        thread
                    )}
                </main>
            </div>
            <Drawer open={rail && !screens.md} onClose={() => setRail(false)} placement="left" size="min(20rem, 88vw)" styles={{ body: { padding: 0 } }} title={t("chat.heading")}>
                {side}
            </Drawer>
            <Drawer
                open={shown && !screens.lg}
                onClose={() => read((now) => ({ ...now, shown: false }))}
                placement="right"
                size="100vw"
                closable={false}
                styles={{ body: { padding: 0 } }}
            >
                {pane}
            </Drawer>
            <Picker open={picking} onClose={() => setPicking(false)} onPick={refer} onOpen={openTarget} edition={hints.language} />
            <Palette open={palette} onClose={() => setPalette(false)} commands={commands} onOpen={openTarget} />
            <Modal
                open={naming !== null}
                title={t(naming?.id ? "chat.dossier.rename" : "chat.dossier.new")}
                okText={t(naming?.id ? "chat.dossier.rename" : "chat.dossier.create")}
                okButtonProps={{ disabled: !naming?.title.trim() }}
                onOk={() => void name()}
                onCancel={() => setNaming(null)}
                destroyOnHidden
            >
                <Input autoFocus maxLength={120} placeholder={t("chat.dossier.namePlaceholder")} value={naming?.title ?? ""} onChange={(event) => setNaming((now) => (now ? { ...now, title: event.target.value } : now))} onPressEnter={() => void name()} />
            </Modal>
            {modalHolder}
        </div>
    );
}
