import { Bubble, Sender } from "@ant-design/x";
import { Button, Tag } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../services/i18n/format";
import { useSession } from "../../services/identity";
import Layout from "../site/Layout";
import { search, type Entry } from "./agent";

// The professional's window over the corpus, scaffolded to its final shape. What is real: the
// thread (ant-design/x, the prochat ask's successor), the citations (the corpus's own index lines,
// linked exactly as the explorer routes them), and the door's sign-in. What is mocked, on the
// record (the window workload's body holds the list): the synthesis — the answer's prose is
// composed from what the search returned, no model, streamed by a timer — and the membership —
// any signed-in session chats; the professional's role, and the api's verification of it, come
// with identity: professional membership and journal.omg.ma's api: keys and authentication. The
// mocked half is replaced, the window keeps its shape and these comments fade.

interface Message {
    key: number;
    role: "user" | "assistant";
    text: string;
    citations: Entry[];
    streaming: boolean;
}

export default function Chat() {
    const { t } = useTranslation();
    const format = useFormat();
    const { client, checking, signedIn } = useSession();
    const [messages, setMessages] = useState<Message[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    const count = useRef<number>(0);

    useEffect(() => () => window.clearInterval(timer.current), []);

    const next = () => ++count.current;
    const edit = (key: number, changed: Partial<Message>) =>
        setMessages((entries) => entries.map((message) => (message.key === key ? { ...message, ...changed } : message)));

    // The mock's stand-in for SSE: a timer types the composed answer word by word, then the
    // citations appear. The engine streams the real thing over the api; this only breathes.
    function stream(key: number, full: string) {
        window.clearInterval(timer.current);
        const words = full.split(/(?<=\s)/);
        let written = 0;
        timer.current = window.setInterval(() => {
            written = Math.min(words.length, written + 3);
            edit(key, { text: words.slice(0, written).join("") });
            if (written >= words.length) {
                window.clearInterval(timer.current);
                edit(key, { streaming: false });
                setBusy(false);
            }
        }, 40);
    }

    async function ask(question: string) {
        setBusy(true);
        const key = next();
        setMessages((entries) => [
            ...entries,
            { key, role: "user", text: question, citations: [], streaming: false },
            { key: key + 1, role: "assistant", text: "", citations: [], streaming: true },
        ]);
        const answer = key + 1;

        try {
            const outcome = await search(question);
            if (outcome.kind === "lines") {
                const dated = (entry: Entry) => format.day(entry.attributes.date ?? "");
                const full =
                    t("chat.mockIntro") +
                    "\n\n" +
                    outcome.entries
                        .map((entry) =>
                            entry.attributes.date
                                ? t("chat.mockLine", { title: entry.attributes.title ?? "", issue: entry.attributes.issue, position: entry.attributes.position, date: dated(entry) })
                                : t("chat.mockLineNotDated", { title: entry.attributes.title ?? "", issue: entry.attributes.issue, position: entry.attributes.position }),
                        )
                        .map((line) => `- ${line}`)
                        .join("\n");
                edit(answer, { citations: outcome.entries });
                stream(answer, full);
            } else {
                stream(answer, t("chat.mockRefusal", { terms: outcome.terms }));
            }
        } catch (error) {
            edit(answer, { text: error instanceof Error ? error.message : String(error), streaming: false });
            setBusy(false);
        }
    }

    // A citation: the index line the answer stands on, opening the explorer's view of it.
    const citation = (entry: Entry): ReactNode => {
        const { language, issue, position } = entry.attributes;
        return (
            <Link
                key={entry.id}
                to={`/explorer/${encodeURIComponent(language)}/${encodeURIComponent(issue)}/${position}`}
                className="no-underline text-inherit"
            >
                <div className="border border-neutral-200 rounded px-3 py-2 max-w-xs">
                    <div dir="auto" className="text-sm line-clamp-2">{entry.attributes.title ?? t("chat.untitled")}</div>
                    <div dir="auto" className="text-xs text-neutral-500">
                        #{issue} · {position}
                        {entry.attributes.date && <> · {format.day(entry.attributes.date)}</>}
                    </div>
                </div>
            </Link>
        );
    };

    const items = messages.map((message) => ({
        key: message.key,
        role: message.role,
        content: (
            <div className="flex flex-col gap-3">
                <p dir="auto" className="whitespace-pre-wrap leading-relaxed">{message.text}</p>
                {!message.streaming && message.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2">{message.citations.map(citation)}</div>
                )}
            </div>
        ),
    }));

    // The session check has not finished: nothing to say yet, not even a locked door.
    if (checking) return null;

    if (!signedIn) {
        return (
            <Layout>
                <section className="flex flex-col gap-4 max-w-3xl">
                    <h1 className="text-3xl font-bold">{t("chat.heading")}</h1>
                    <p className="text-xl">{t("chat.locked")}</p>
                    <div>
                        <Button type="primary" onClick={() => client.login({ redirectUri: window.location.origin + "/chat" })}>
                            {t("common.signIn")}
                        </Button>
                    </div>
                </section>
            </Layout>
        );
    }

    return (
        <Layout>
            <section className="flex flex-col grow gap-4">
                <div className="flex items-center gap-3">
                    <h1 className="text-3xl font-bold">{t("chat.heading")}</h1>
                    <Tag color="orange">{t("chat.mock")}</Tag>
                </div>
                <p className="max-w-3xl">{t("chat.lead")}</p>
                <div className="grow flex flex-col gap-4 max-w-3xl min-h-0">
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
            </section>
        </Layout>
    );
}
