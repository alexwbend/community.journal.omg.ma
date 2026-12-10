import { Button, Tag } from "antd";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useFormat } from "../../services/i18n/format";
import type { Block, CaseBlock, EvaluationBlock, Reference, ScopeBlock, SteerBlock } from "../../services/chat/blocks";
import { asTarget, explorerPath, sourceName, type Target } from "./workbench";

// A message's blocks, rendered: the answer's parts as the contract names them
// (services/chat/blocks.ts). Everything that points into the corpus - a reference card, a
// verdict's article, the act an evaluation decided, a source of the scope - opens in the
// workbench's reader pane beside the thread (`onOpen`), at the article it names; the same link,
// opened in a new tab, is the explorer's.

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

// A link into the corpus: a plain click opens the pane; with a modifier, or as a copied
// address, it is the explorer's own page.
export function Open({ target, onOpen, className, id, children }: { target: Target; onOpen: (target: Target) => void; className?: string; id?: string; children: ReactNode }) {
    return (
        <a
            id={id}
            href={explorerPath(target)}
            className={className}
            onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                onOpen(target);
            }}
        >
            {children}
        </a>
    );
}

// Model prose, rendered: markdown, and the [n] markers it writes as links to the reference cards
// - only the numbers the message actually carries become links, anything else stays text.
function Markdown({ text, numbers, scope }: { text: string; numbers: Set<number>; scope: string }) {
    const linked = text.replace(/\[(\d+)\]/g, (marker, n: string) => (numbers.has(Number(n)) ? `[[${n}]](#reference-${scope}-${n})` : marker));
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

function VerdictCard({ verdict, act, onOpen }: { verdict: EvaluationBlock["groups"][number]["items"][number]; act: Target; onOpen: (target: Target) => void }) {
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
                        <Open
                            key={source.id}
                            target={{ ...act, eId: source.id.replace(/^#/, ""), view: "act" }}
                            onOpen={onOpen}
                            className="text-xs underline decoration-dotted underline-offset-2"
                        >
                            {source.text}
                        </Open>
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

function Evaluation({ block, onOpen }: { block: EvaluationBlock; onOpen: (target: Target) => void }) {
    const { t } = useTranslation();
    const format = useFormat();
    const act: Target = { language: block.act.language, issue: block.act.number, position: block.act.position, title: block.title };
    const engine = block.backend === "scasp" ? "s(CASP)" : block.backend;
    return (
        <div className="flex flex-col gap-4">
            <header className="flex flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Open target={act} onOpen={onOpen} className="font-medium underline decoration-dotted underline-offset-2">
                        <span dir="auto">{block.title ?? `Act ${block.act.language}/${block.act.number}/${block.act.position}`}</span>
                    </Open>
                    <Open target={{ ...act, view: "rules" }} onOpen={onOpen} className="text-xs underline decoration-dotted underline-offset-2">
                        {t("chat.pane.views.rules")}
                    </Open>
                </div>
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
                            <VerdictCard key={verdict.norm} verdict={verdict} act={act} onOpen={onOpen} />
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

// The case as it was read out of the professional's words: the facts the verdicts below were
// decided on, theirs to check. Only the lines are shown; the request the block also carries is
// the evaluator's, kept for the next turn.
function Case({ block }: { block: CaseBlock }) {
    const { t } = useTranslation();
    const format = useFormat();
    if (block.facts.length === 0 && block.open.length === 0) return null;
    return (
        <div className="border border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-1.5">
            <p className="text-sm font-medium m-0">{t("chat.case.title")}</p>
            {block.facts.length > 0 && (
                <ul className="flex flex-col gap-0.5 list-none p-0 m-0">
                    {block.facts.map((fact, index) => (
                        <li key={index} dir="auto" className="text-sm">
                            {fact}
                        </li>
                    ))}
                </ul>
            )}
            {block.open.length > 0 && (
                <p dir="auto" className="text-xs text-[var(--muted)] m-0">
                    {t("chat.case.open")}: {block.open.join(", ")}
                </p>
            )}
            <p className="text-xs text-[var(--muted)] m-0">
                {block.asOf && <>{t("chat.asOf", { date: format.day(block.asOf) })} · </>}
                {t("chat.case.hint")}
            </p>
        </div>
    );
}

function References({ entries, scope, onOpen }: { entries: Reference[]; scope: string; onOpen: (target: Target) => void }) {
    const { t } = useTranslation();
    const format = useFormat();
    return (
        <div className="flex flex-wrap gap-2">
            {entries.map((entry) => (
                <Open
                    key={entry.n}
                    id={`reference-${scope}-${entry.n}`}
                    target={{ language: entry.language, issue: entry.issue, position: entry.position, title: entry.title, ...(entry.eId ? { eId: entry.eId, view: "act" as const } : {}) }}
                    onOpen={onOpen}
                    className="!no-underline !text-inherit scroll-mt-4"
                >
                    <div className="border border-[var(--line)] rounded px-3 py-2 max-w-xs flex gap-2 hover:border-[var(--accent)]">
                        <span className="text-xs text-[var(--muted)]">[{entry.n}]</span>
                        <div>
                            {entry.label && (
                                <div dir="auto" className="text-xs font-medium">
                                    {entry.label}
                                </div>
                            )}
                            <div dir="auto" className="text-sm line-clamp-2">
                                {entry.title ?? t("chat.untitled")}
                            </div>
                            <div dir="auto" className="text-xs text-[var(--muted)]">
                                #{entry.issue} · {entry.position}
                                {entry.date && <> · {format.day(entry.date)}</>}
                            </div>
                        </div>
                    </div>
                </Open>
            ))}
        </div>
    );
}

// The scope, said: where the answer could look, the sources it was given, and the hints in
// force. On a question it is what the professional set; on an answer, what was applied.
export function Scope({ block, onOpen }: { block: ScopeBlock; onOpen: (target: Target) => void }) {
    const { t } = useTranslation();
    const format = useFormat();
    const { hints } = block;
    return (
        <div className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{t(`chat.scope.mode.${block.mode}`)}</span>
                {block.sources.map((source, index) => (
                    <Open key={index} target={asTarget(source)} onOpen={onOpen} className="!no-underline">
                        <Tag className="!me-0 max-w-64 truncate align-bottom cursor-pointer">
                            <span dir="auto">{sourceName(source, t("chat.untitled"))}</span>
                        </Tag>
                    </Open>
                ))}
            </div>
            {(hints.language || hints.type || hints.from || hints.to || hints.asOf) && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {hints.language && <Tag className="!me-0">{t(`common.editions.${hints.language}`)}</Tag>}
                    {hints.type && <Tag className="!me-0">{t(`common.types.${hints.type}`, { defaultValue: hints.type })}</Tag>}
                    {(hints.from || hints.to) && (
                        <Tag className="!me-0">
                            {hints.from ? format.day(hints.from) : "…"} → {hints.to ? format.day(hints.to) : "…"}
                        </Tag>
                    )}
                    {hints.asOf && <Tag className="!me-0">{t("chat.asOf", { date: format.day(hints.asOf) })}</Tag>}
                </div>
            )}
            {hints.note && (
                <p dir="auto" className="m-0 italic">
                    {t("chat.hints.noteSaid")}: {hints.note}
                </p>
            )}
        </div>
    );
}

function Steer({ block, onAsk, onFill, busy }: { block: SteerBlock; onAsk: (question: string) => void; onFill: (text: string) => void; busy: boolean }) {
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
                            disabled={busy && option.send !== undefined}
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

// `scope` is the message's own key: the reference anchors of one answer must not answer to the
// markers of another. `busy` holds the chips that send while an answer is still composing.
export default function Blocks({
    blocks,
    onAsk,
    onFill,
    onOpen,
    latest,
    scope,
    busy,
}: {
    blocks: Block[];
    onAsk: (question: string) => void;
    onFill: (text: string) => void;
    onOpen: (target: Target) => void;
    latest: boolean;
    scope: string;
    busy: boolean;
}) {
    const numbers = new Set(blocks.flatMap((block) => (block.kind === "references" ? block.entries.map((entry) => entry.n) : [])));
    return (
        <div className="flex flex-col gap-4">
            {blocks.map((block, index) => {
                switch (block.kind) {
                    case "text":
                        return block.markdown ? (
                            <Markdown key={index} text={block.text} numbers={numbers} scope={scope} />
                        ) : (
                            <p key={index} dir="auto" className="whitespace-pre-wrap leading-relaxed m-0">
                                {block.text}
                            </p>
                        );
                    case "scope":
                        return <Scope key={index} block={block} onOpen={onOpen} />;
                    case "case":
                        return <Case key={index} block={block} />;
                    case "evaluation":
                        return <Evaluation key={index} block={block} onOpen={onOpen} />;
                    case "references":
                        return <References key={index} entries={block.entries} scope={scope} onOpen={onOpen} />;
                    case "steer":
                        return <Steer key={index} block={block} onAsk={onAsk} onFill={onFill} busy={busy} />;
                    case "suggestions":
                        // The offer belongs to the answer that was just given; older ones stay quiet.
                        return latest ? (
                            <div key={index} className="flex flex-wrap gap-2">
                                {block.items.map((item) => (
                                    <Button key={item} size="small" disabled={busy} onClick={() => onAsk(item)}>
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
