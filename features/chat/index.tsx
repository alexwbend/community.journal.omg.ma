import { Bubble, Conversations, Sender } from "@ant-design/x";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, Tag, message } from "antd";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../services/i18n/format";
import { useSession } from "../../services/identity";
import Layout from "../site/Layout";
import { type Citation, ask as askEngine, createConversation, deleteConversation, listConversations, readConversation } from "./history";

// The professional's window over the corpus. The engine composes every answer server-side —
// confined to what the corpus holds, cited back to it, streamed delta by delta (resources/chat.ts
// and services/chat) — and the window's work is reading: the thread, the streaming words, the
// citations under them opening the explorer at the cited text, the conversations kept in history
// on the server's side. The membership is proven at the door — the professional's role on a
// verified token — exactly as identity's record and openapi.yaml say.

interface Message {
    key: string;
    role: "user" | "assistant";
    text: string;
    citations: Citation[];
    streaming: boolean;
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

    // Ask, and the engine answers as it composes: the deltas grow the streaming message, and the
    // end carries the citations the answer stands on. The conversation this exchange belongs to
    // is captured now — the thread may be switched while an answer composes itself, and the
    // exchange must not follow the switch.
    async function ask(question: string) {
        setBusy(true);
        const asked = next();
        const answer = next();
        setMessages((entries) => [
            ...entries,
            { key: asked, role: "user", text: question, citations: [], streaming: false },
            { key: answer, role: "assistant", text: "", citations: [], streaming: true },
        ]);

        try {
            const where = current ?? await createConversation(await word(), question.slice(0, 80));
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

    // The read of the engine's stream. The text accumulates in this scope — the state inside a
    // callback would still see the messages as they were when the callback was made — and lands
    // whole in the bubble; the end names its citations, or the failure of composing them.
    async function stream(answer: string, where: string, question: string) {
        let text = "";
        await askEngine(await word(), where, question, (event) => {
            if ("text" in event) {
                text += event.text;
                edit(answer, { text });
            } else if ("done" in event) {
                edit(answer, { citations: event.done.citations, streaming: false });
                setBusy(false);
                navigation.invalidateQueries({ queryKey: ["chat", "conversations"] });
            } else if ("failed" in event) {
                edit(answer, { text: (text ? `${text}\n\n` : "") + event.failed, streaming: false });
                setBusy(false);
            }
        });
    }

    // A citation: the entry the answer stands on, opening the explorer's view of it.
    const citation = (entry: Citation, key: string): ReactNode => (
        <Link
            key={key}
            to={`/explorer/${encodeURIComponent(entry.language)}/${encodeURIComponent(entry.issue)}/${entry.position}`}
            className="no-underline text-inherit"
        >
            <div className="border border-neutral-200 rounded px-3 py-2 max-w-xs">
                <div dir="auto" className="text-sm line-clamp-2">{entry.title ?? t("chat.untitled")}</div>
                <div dir="auto" className="text-xs text-neutral-500">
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

    const items = messages.map((message) => ({
        key: message.key,
        role: message.role,
        content: (
            <div className="flex flex-col gap-3">
                <p dir="auto" className="whitespace-pre-wrap leading-relaxed">{message.text}</p>
                {!message.streaming && message.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2">{message.citations.map((entry, index) => citation(entry, `${message.key}-${index}`))}</div>
                )}
            </div>
        ),
    }));

    const panel = (
        <div className="flex flex-col gap-4 w-64 shrink-0">
            <Button onClick={() => { setCurrent(undefined); setMessages([]); }}>{t("chat.newChat")}</Button>
            {conversations.isError ? (
                <p className="text-red-500">{t("chat.loadFailed")}</p>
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
    if (checking) return null;

    if (!signedIn || !professional) {
        return (
            <Layout>
                <section className="flex flex-col gap-4 max-w-3xl">
                    <h1 className="text-3xl font-bold">{t("chat.heading")}</h1>
                    {!signedIn ? (
                        <>
                            <p className="text-xl">{t("chat.locked")}</p>
                            <div>
                                <Button type="primary" onClick={() => client.login({ redirectUri: window.location.origin + "/chat" })}>
                                    {t("common.signIn")}
                                </Button>
                            </div>
                        </>
                    ) : (
                        <>
                            <p className="text-xl">{t("chat.notProfessional")}</p>
                            <div>
                                <Button onClick={() => client.logout({ redirectUri: window.location.origin })}>
                                    {t("common.signOut")}
                                </Button>
                            </div>
                        </>
                    )}
                </section>
            </Layout>
        );
    }

    return (
        <Layout>
            <section className="flex flex-col grow gap-4">
                <div className="flex items-center gap-3">
                    <h1 className="text-3xl font-bold">{t("chat.heading")}</h1>
                    <Tag>{t("chat.engine")}</Tag>
                </div>
                <p className="max-w-3xl">{t("chat.lead")}</p>
                <div className="grow flex flex-col-reverse md:flex-row gap-6 min-h-0">
                    <div className="min-w-0 grow flex flex-col gap-4 max-w-3xl">
                        <div className="grow min-h-80 overflow-y-auto pe-1">
                            {messages.length === 0 ? (
                                <p className="text-neutral-500">{t("chat.welcome")}</p>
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
