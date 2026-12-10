import { Bubble, Conversations, Sender } from "@ant-design/x";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, Spin, Tag, message } from "antd";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useFormat } from "../../services/i18n/format";
import { useSession } from "../../services/identity";
import type { Block, EvaluationBlock, Reference, SteerBlock } from "../../services/chat/blocks";
import Layout from "../site/Layout";
import { type Citation, ask as askEngine, createConversation, deleteConversation, listConversations, readConversation } from "./history";
import PageHeader from "../../components/PageHeader";

// The professional's window over the corpus. The engine composes every answer server-side -
// confined to what the corpus holds, cited back to it, streamed delta by delta (resources/chat.ts
// and services/chat) - and the window's work is reading: the thread, the streaming words, the
// answer's blocks (a rule evaluation with its verdicts and articles, the references it cited,
// what to add to the case, what to ask next), the citations opening the explorer at the cited
// text, the conversations kept in history on the server's side. The membership is proven at the
// door - the professional's role on a verified token - exactly as identity's record and
// openapi.yaml say.

interface Message {
    key: string;
    role: "user" | "assistant";
    text: string;
    blocks: Block[];
    citations: Citation[];
    streaming: boolean;
}

// A verdict's modality: the IR's name, and the colour the window gives it. The label is the
// locale's own; the statement stays in the act's terms.
const MODALITY_COLOR: Record<string, string> = {
    obligation: "blue",
    permission: "green",
    prohibition: "red",
    right: "green",
    compliance: "blue",
    reparation: "orange",
    constitutive: "default",
};

// Model prose, rendered: markdown, and the [n] markers it writes as links to the reference cards
// - only the numbers the message actually carries become links, anything else stays text.
function Markdown({ text, numbers }: { text: string; numbers: Set<number> }) {
    const linked = text.replace(/\[(\d+)\]/g, (marker, n: string) => (numbers.has(Number(n)) ? `[[${n}]](#reference-${n})` : marker));
    return (
        <div dir="auto" className="leading-relaxed">
            <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                    p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                    ul: ({ children }) => <ul className="list-disc ps-5 flex flex-col gap-1 mb-2">{children}</ul>,
                    ol: ({ children }) => <ol className="list-decimal ps-5 flex flex-col gap-1 mb-2">{children}</ol>,
                    li: ({ children }) => <li>{children}</li>,
                    a: ({ href, children }) => (
                        <a href={href} className="underline decoration-dotted underline-offset-2">
                            {children}
                        </a>
                    ),
                    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
                    code: ({ children }) => <code className="font-mono text-xs bg-black/5 dark:bg-white/10 px-1 rounded">{children}</code>,
                }}
            >
                {linked}
            </ReactMarkdown>
        </div>
    );
}

function VerdictCard({ verdict, explorer }: { verdict: EvaluationBlock["groups"][number]["items"][number]; explorer: string }) {
    const { t } = useTranslation();
    const modality = verdict.modality.toLowerCase();
    return (
        <li className="border border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <Tag color={MODALITY_COLOR[modality] ?? "default"} className="!me-0">
                    {t(`chat.modality.${modality}`, { defaultValue: modality })}
                </Tag>
                <span dir="auto" className="text-sm grow">
                    {verdict.content || t("chat.statement")}
                </span>
                <span className="text-xs text-[var(--muted)] font-mono">{verdict.norm}</span>
            </div>
            {verdict.sources.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {verdict.sources.map((source) => (
                        <Link
                            key={source.id}
                            to={`${explorer}#${source.id.replace(/^#/, "")}`}
                            className="text-xs underline decoration-dotted underline-offset-2"
                        >
                            {source.text}
                        </Link>
                    ))}
                </div>
            )}
            {verdict.why.length > 0 && (
                <details>
                    <summary className="text-xs cursor-pointer text-[var(--muted)] select-none">{t("chat.why")}</summary>
                    <div className="flex flex-col gap-1 mt-1">
                        {verdict.why.map((line, index) => (
                            <p key={index} className="text-xs" dir="auto">
                                <span className="font-medium">{t(`chat.reason.${line.kind}`)}:</span> {line.items.join("; ")}
                            </p>
                        ))}
                    </div>
                </details>
            )}
        </li>
    );
}

function Evaluation({ block }: { block: EvaluationBlock }) {
    const { t } = useTranslation();
    const format = useFormat();
    const explorer = `/explorer/${encodeURIComponent(block.act.language)}/${encodeURIComponent(block.act.number)}/${block.act.position}`;
    const engine = block.backend === "scasp" ? "s(CASP)" : block.backend;
    return (
        <div className="flex flex-col gap-4">
            <header className="flex flex-col gap-1">
                <Link to={explorer} dir="auto" className="font-medium underline decoration-dotted underline-offset-2">
                    {block.title ?? `Act ${block.act.language}/${block.act.number}/${block.act.position}`}
                </Link>
                <p className="text-xs text-[var(--muted)]">
                    {block.date && <>{t("chat.published", { date: format.day(block.date) })} · </>}
                    {t("chat.decidedBy", { engine })}
                    {block.asOf && <> · {t("chat.asOf", { date: format.day(block.asOf) })}</>}
                </p>
            </header>
            {block.groups.map((group) => (
                <section key={group.outcome} className="flex flex-col gap-2">
                    <h4 className="text-sm font-medium m-0">
                        {t(`chat.outcome.${group.outcome}`)} ({group.items.length})
                    </h4>
                    <ul className="flex flex-col gap-2 list-none p-0 m-0">
                        {group.items.map((verdict) => (
                            <VerdictCard key={verdict.norm} verdict={verdict} explorer={explorer} />
                        ))}
                    </ul>
                </section>
            ))}
            {block.notes.length > 0 && (
                <section className="flex flex-col gap-1">
                    <h4 className="text-sm font-medium m-0">{t("chat.notes")}</h4>
                    <ul className="text-xs text-[var(--muted)] list-disc ps-5 m-0">
                        {block.notes.map((note, index) => (
                            <li key={index} dir="auto">
                                {note}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}

function References({ entries }: { entries: Reference[] }) {
    const { t } = useTranslation();
    const format = useFormat();
    return (
        <div className="flex flex-wrap gap-2">
            {entries.map((entry) => (
                <Link
                    key={entry.n}
                    id={`reference-${entry.n}`}
                    to={`/explorer/${encodeURIComponent(entry.language)}/${encodeURIComponent(entry.issue)}/${entry.position}`}
                    className="no-underline text-inherit scroll-mt-4"
                >
                    <div className="border border-[var(--line)] rounded px-3 py-2 max-w-xs flex gap-2">
                        <span className="text-xs text-[var(--muted)]">[{entry.n}]</span>
                        <div>
                            <div dir="auto" className="text-sm line-clamp-2">
                                {entry.title ?? t("chat.untitled")}
                            </div>
                            <div dir="auto" className="text-xs text-[var(--muted)]">
                                #{entry.issue} · {entry.position}
                                {entry.date && <> · {format.day(entry.date)}</>}
                            </div>
                        </div>
                    </div>
                </Link>
            ))}
        </div>
    );
}

function Steer({ block, onAsk, onFill }: { block: SteerBlock; onAsk: (question: string) => void; onFill: (text: string) => void }) {
    const { t } = useTranslation();
    return (
        <div className="border border-dashed border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-2">
            <p className="text-sm m-0">{t(`chat.steer.${block.reason}`)}</p>
            {block.detail.length > 0 && (
                <ul className="flex flex-col gap-0.5 list-none p-0 m-0">
                    {block.detail.map((line, index) => (
                        <li key={index} dir="auto" className="text-xs text-[var(--muted)]">
                            {line}
                        </li>
                    ))}
                </ul>
            )}
            {block.options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {block.options.map((option, index) => (
                        <Button
                            key={index}
                            size="small"
                            onClick={() => (option.send ? onAsk(option.send) : option.fill !== undefined ? onFill(option.fill) : undefined)}
                        >
                            {option.label}
                        </Button>
                    ))}
                </div>
            )}
        </div>
    );
}

function Blocks({ blocks, onAsk, onFill, latest }: { blocks: Block[]; onAsk: (question: string) => void; onFill: (text: string) => void; latest: boolean }) {
    const numbers = new Set(blocks.flatMap((block) => (block.kind === "references" ? block.entries.map((entry) => entry.n) : [])));
    return (
        <div className="flex flex-col gap-4">
            {blocks.map((block, index) => {
                switch (block.kind) {
                    case "text":
                        return block.markdown ? (
                            <Markdown key={index} text={block.text} numbers={numbers} />
                        ) : (
                            <p key={index} dir="auto" className="whitespace-pre-wrap leading-relaxed m-0">
                                {block.text}
                            </p>
                        );
                    case "evaluation":
                        return <Evaluation key={index} block={block} />;
                    case "references":
                        return <References key={index} entries={block.entries} />;
                    case "steer":
                        return <Steer key={index} block={block} onAsk={onAsk} onFill={onFill} />;
                    case "suggestions":
                        // The offer belongs to the answer that was just given; older ones stay quiet.
                        return latest ? (
                            <div key={index} className="flex flex-wrap gap-2">
                                {block.items.map((item) => (
                                    <Button key={item} size="small" onClick={() => onAsk(item)}>
                                        {item}
                                    </Button>
                                ))}
                            </div>
                        ) : null;
                    case "error":
                        return (
                            <p key={index} className="text-sm text-[var(--fail)] m-0">
                                {block.text}
                            </p>
                        );
                }
            })}
        </div>
    );
}

export default function Chat() {
    const { t } = useTranslation();
    const format = useFormat();
    const { client, checking, signedIn, professional } = useSession();
    const navigation = useQueryClient();
    const [modal, modalHolder] = Modal.useModal();
    const [messages, setMessages] = useState<Message[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    // No current conversation: the thread starts fresh, and the first question creates one.
    const [current, setCurrent] = useState<string | undefined>(undefined);
    const local = { current: 0 };

    // The session's word: the access token, refreshed when it is about to age out. History rides
    // on it; the api names the account from it.
    async function word(): Promise<string> {
        await client.updateToken(30);
        return client.token ?? "";
    }

    const conversations = useQuery({
        queryKey: ["chat", "conversations"],
        queryFn: async () => listConversations(await word()),
        enabled: signedIn && professional,
    });

    const next = () => `local-${++local.current}`;
    const edit = (key: string, changed: Partial<Message>) =>
        setMessages((entries) => entries.map((message) => (message.key === key ? { ...message, ...changed } : message)));

    // Ask, and the engine answers as it composes: the deltas grow the streaming message, the
    // blocks arrive as they are decided, and the end carries the answer whole. The conversation
    // this exchange belongs to is captured now - the thread may be switched while an answer
    // composes itself, and the exchange must not follow the switch.
    async function ask(question: string) {
        setBusy(true);
        const asked = next();
        const answer = next();
        setMessages((entries) => [
            ...entries,
            { key: asked, role: "user", text: question, blocks: [], citations: [], streaming: false },
            { key: answer, role: "assistant", text: "", blocks: [], citations: [], streaming: true },
        ]);

        try {
            const where = current ?? (await createConversation(await word(), question.slice(0, 80)));
            if (current === undefined) {
                setCurrent(where);
                navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
            }
            await stream(answer, where, question);
        } catch (error) {
            edit(answer, { text: error instanceof Error ? error.message : String(error), streaming: false });
            setBusy(false);
        }
    }

    // The read of the engine's stream. The text and blocks accumulate in this scope - the state
    // inside a callback would still see the messages as they were when the callback was made -
    // and land whole in the bubble; the end names the citations, or the failure of composing.
    async function stream(answer: string, where: string, question: string) {
        let text = "";
        const blocks: Block[] = [];
        await askEngine(await word(), where, question, (event) => {
            if ("text" in event) {
                text += event.text;
                const last = blocks[blocks.length - 1];
                if (last?.kind === "text") blocks[blocks.length - 1] = { ...last, text };
                else blocks.push({ kind: "text", text });
                edit(answer, { text, blocks: [...blocks] });
            } else if ("block" in event) {
                blocks.push(event.block);
                edit(answer, { blocks: [...blocks] });
            } else if ("done" in event) {
                edit(answer, { blocks: event.done.blocks ?? blocks, citations: event.done.citations, streaming: false });
                setBusy(false);
                navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
            } else if ("failed" in event) {
                edit(answer, { text: (text ? `${text}\n\n` : "") + event.failed, streaming: false });
                setBusy(false);
            }
        });
    }

    // A citation, for messages stored before blocks: the entry the answer stood on.
    const citation = (entry: Citation, key: string): ReactNode => (
        <Link
            key={key}
            to={`/explorer/${encodeURIComponent(entry.language)}/${encodeURIComponent(entry.issue)}/${entry.position}`}
            className="no-underline text-inherit"
        >
            <div className="border border-[var(--line)] rounded px-3 py-2 max-w-xs">
                <div dir="auto" className="text-sm line-clamp-2">{entry.title ?? t("chat.untitled")}</div>
                <div dir="auto" className="text-xs text-[var(--muted)]">
                    #{entry.issue} · {entry.position}
                    {entry.date && <> · {format.day(entry.date)}</>}
                </div>
            </div>
        </Link>
    );

    async function open(id: string) {
        setCurrent(id);
        try {
            const history = await readConversation(await word(), id);
            setMessages(history.messages.map((spoken) => ({
                key: spoken.id,
                role: spoken.role,
                text: spoken.text,
                blocks: spoken.blocks,
                citations: spoken.citations,
                streaming: false,
            })));
        } catch (error) {
            message.error(error instanceof Error ? error.message : String(error));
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
                    if (current === id) {
                        setCurrent(undefined);
                        setMessages([]);
                    }
                    navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
                } catch (error) {
                    message.error(error instanceof Error ? error.message : String(error));
                }
            },
        });
    }

    const items = messages.map((message, index) => ({
        key: message.key,
        role: message.role,
        content: (
            <div className="flex flex-col gap-3">
                {message.blocks.length > 0 ? (
                    <Blocks blocks={message.blocks} onAsk={(question) => void ask(question)} onFill={setDraft} latest={index === messages.length - 1} />
                ) : message.streaming && !message.text ? (
                    <Spin size="small" />
                ) : (
                    <p dir="auto" className="whitespace-pre-wrap leading-relaxed m-0">{message.text}</p>
                )}
                {!message.streaming && message.blocks.length === 0 && message.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2">{message.citations.map((entry, position) => citation(entry, `${message.key}-${position}`))}</div>
                )}
            </div>
        ),
    }));

    const panel = (
        <div className="flex flex-col gap-4 w-64 shrink-0">
            <Button onClick={() => { setCurrent(undefined); setMessages([]); }}>{t("chat.newChat")}</Button>
            {conversations.isError ? (
                <p className="text-[var(--fail)]">{t("chat.loadFailed")}</p>
            ) : (
                <Conversations
                    items={(conversations.data ?? []).map((conversation) => ({
                        key: conversation.id,
                        label: <span dir="auto">{conversation.attributes.title}</span>,
                    }))}
                    activeKey={current}
                    onActiveChange={(key) => void open(key as string)}
                    menu={(conversation) => ({
                        items: [{ key: "delete", label: t("chat.delete"), danger: true }],
                        onClick: () => remove(conversation.key as string),
                    })}
                />
            )}
        </div>
    );

    // The session check has not finished: nothing to say yet, not even a locked door.
    if (checking) {
        return (
            <Layout>
                <div className="grow flex items-center justify-center"><Spin /></div>
            </Layout>
        );
    }

    if (!signedIn || !professional) {
        return (
            <Layout>
                <section className="flex flex-col gap-6 max-w-3xl">
                    <PageHeader
                        size="hero"
                        title={t("chat.heading")}
                        description={t(signedIn ? "chat.notProfessional" : "chat.locked")}
                    />
                    <div>
                        {!signedIn ? (
                            <Button type="primary" onClick={() => client.login({ redirectUri: window.location.origin + "/chat" })}>
                                {t("common.signIn")}
                            </Button>
                        ) : (
                            <Button onClick={() => client.logout({ redirectUri: window.location.href })}>
                                {t("backoffice.guard.switch")}
                            </Button>
                        )}
                    </div>
                </section>
            </Layout>
        );
    }

    return (
        <Layout wide>
            <section className="flex flex-col grow gap-6">
                <PageHeader title={t("chat.heading")} meta={<Tag className="!me-0">{t("chat.engine")}</Tag>} description={t("chat.lead")} />
                <div className="grow flex flex-col-reverse md:flex-row gap-6 min-h-0">
                    <div className="min-w-0 grow flex flex-col gap-4 max-w-3xl">
                        <div className="grow min-h-80 overflow-y-auto pe-1">
                            {messages.length === 0 ? (
                                <p className="text-[var(--muted)]">{t("chat.welcome")}</p>
                            ) : (
                                <Bubble.List
                                    items={items}
                                    role={{ assistant: { placement: "start" }, user: { placement: "end" } }}
                                />
                            )}
                        </div>
                        <Sender
                            value={draft}
                            placeholder={t("chat.placeholder")}
                            loading={busy}
                            onChange={setDraft}
                            onSubmit={(question) => {
                                const trimmed = question.trim();
                                if (trimmed) void ask(trimmed);
                                setDraft("");
                            }}
                        />
                    </div>
                    {panel}
                </div>
            </section>
            {modalHolder}
        </Layout>
    );
}
