import { ControlOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Sender } from "@ant-design/x";
import { Badge, Button, Input, Popover, Segmented, Select, Tag, Tooltip } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NOTE_CHARS, SOURCES_MAX, sourceKey } from "../../services/chat/scope";
import type { Hints, Source } from "../../services/chat/scope";
import { useFormat } from "../../services/i18n/format";
import { TYPES, asTarget, sourceName, type Target } from "./workbench";

// The composer: the question, and what it is asked under. The references sit above the words as
// chips - a text, or one article of it - and with any the answer is drawn from them alone
// unless the professional widens it to the corpus, in one visible switch. The hints are theirs
// too: the edition, the kind of text, the period, the date the question stands at, and a note on
// how to read it. Nothing here is the system's guess; what is shown is what is sent, and the
// answer says it back.

const count = (hints: Hints) => Object.keys(hints).filter((name) => name !== "widen").length;

function HintsForm({ hints, onHints, onStanding }: { hints: Hints; onHints: (hints: Hints) => void; onStanding?: () => void }) {
    const { t } = useTranslation();
    // A hint set, or - emptied - taken away: no key is kept for a value that says nothing.
    const set = (change: Partial<Hints>) => {
        const next: Record<string, unknown> = { ...hints, ...change };
        for (const name of Object.keys(next)) if (next[name] === undefined || next[name] === "") delete next[name];
        onHints(next as Hints);
    };
    const field = "flex flex-col gap-1 text-xs text-[var(--muted)]";
    return (
        <div className="w-80 max-w-[80vw] flex flex-col gap-3">
            <label className={field}>
                {t("chat.hints.edition.label")}
                <Segmented
                    size="small"
                    className="self-start"
                    value={hints.language ?? "all"}
                    onChange={(value) => set({ language: value === "all" ? undefined : (value as "ar" | "fr") })}
                    options={[
                        { value: "all", label: t("chat.hints.edition.all") },
                        { value: "ar", label: t("common.editions.ar") },
                        { value: "fr", label: t("common.editions.fr") },
                    ]}
                />
            </label>
            <label className={field}>
                {t("chat.hints.type")}
                <Select
                    size="small"
                    allowClear
                    showSearch
                    placeholder={t("chat.hints.any")}
                    value={hints.type}
                    onChange={(value) => set({ type: value })}
                    options={TYPES.map((type) => ({ value: type, label: t(`common.types.${type}`, { defaultValue: type }) }))}
                />
            </label>
            <div className={field}>
                {t("chat.hints.period")}
                <div className="flex items-center gap-2">
                    <Input size="small" type="date" aria-label={t("chat.hints.from")} value={hints.from ?? ""} max={hints.to} onChange={(event) => set({ from: event.target.value })} />
                    <span>→</span>
                    <Input size="small" type="date" aria-label={t("chat.hints.to")} value={hints.to ?? ""} min={hints.from} onChange={(event) => set({ to: event.target.value })} />
                </div>
            </div>
            <label className={field}>
                {t("chat.hints.asOf")}
                <Input size="small" type="date" value={hints.asOf ?? ""} onChange={(event) => set({ asOf: event.target.value })} />
                <span>{t("chat.hints.asOfHelp")}</span>
            </label>
            <label className={field}>
                {t("chat.hints.note")}
                <Input.TextArea
                    autoSize={{ minRows: 2, maxRows: 5 }}
                    maxLength={NOTE_CHARS}
                    placeholder={t("chat.hints.notePlaceholder")}
                    value={hints.note ?? ""}
                    onChange={(event) => set({ note: event.target.value })}
                />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="small" type="text" disabled={count(hints) === 0} onClick={() => onHints(hints.widen ? { widen: true } : {})}>
                    {t("chat.hints.clear")}
                </Button>
                {onStanding && (
                    <Tooltip title={t("chat.hints.standingHelp")}>
                        <Button size="small" onClick={onStanding}>
                            {t("chat.hints.standing")}
                        </Button>
                    </Tooltip>
                )}
            </div>
        </div>
    );
}

export default function Composer({
    draft,
    onDraft,
    busy,
    onSubmit,
    references,
    onReferences,
    hints,
    onHints,
    onStanding,
    onPicker,
    onOpen,
}: {
    draft: string;
    onDraft: (draft: string) => void;
    busy: boolean;
    onSubmit: (question: string) => void;
    references: Source[];
    onReferences: (references: Source[]) => void;
    hints: Hints;
    onHints: (hints: Hints) => void;
    // Present in a dossier: the hints as they stand become the dossier's own.
    onStanding?: () => void;
    onPicker: () => void;
    onOpen: (target: Target) => void;
}) {
    const { t } = useTranslation();
    const format = useFormat();
    const [hinting, setHinting] = useState(false);
    const drop = (name: keyof Hints) => {
        const next = { ...hints };
        delete next[name];
        if (name === "from") delete next.to;
        onHints(next);
    };

    return (
        <div className="flex flex-col gap-2">
            {(references.length > 0 || count(hints) > 0) && (
                <div className="flex flex-col gap-1.5">
                    {references.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            {references.map((source) => (
                                <Tag
                                    key={sourceKey(source)}
                                    closable
                                    onClose={() => onReferences(references.filter((entry) => sourceKey(entry) !== sourceKey(source)))}
                                    className="!me-0 max-w-72 inline-flex items-center"
                                >
                                    <button
                                        type="button"
                                        dir="auto"
                                        className="truncate bg-transparent border-0 p-0 cursor-pointer text-inherit"
                                        title={sourceName(source, t("chat.untitled"))}
                                        onClick={() => onOpen(asTarget(source))}
                                    >
                                        {sourceName(source, t("chat.untitled"))}
                                    </button>
                                </Tag>
                            ))}
                            <Segmented
                                size="small"
                                value={hints.widen ? "first" : "references"}
                                onChange={(value) => {
                                    const { widen: _, ...rest } = hints;
                                    onHints(value === "first" ? { ...rest, widen: true } : rest);
                                }}
                                options={[
                                    { value: "references", label: t("chat.scope.only") },
                                    { value: "first", label: t("chat.scope.widen") },
                                ]}
                            />
                        </div>
                    )}
                    {count(hints) > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            {hints.language && (
                                <Tag closable onClose={() => drop("language")} className="!me-0">
                                    {t(`common.editions.${hints.language}`)}
                                </Tag>
                            )}
                            {hints.type && (
                                <Tag closable onClose={() => drop("type")} className="!me-0">
                                    {t(`common.types.${hints.type}`, { defaultValue: hints.type })}
                                </Tag>
                            )}
                            {(hints.from || hints.to) && (
                                <Tag closable onClose={() => drop("from")} className="!me-0">
                                    {hints.from ? format.day(hints.from) : "…"} → {hints.to ? format.day(hints.to) : "…"}
                                </Tag>
                            )}
                            {hints.asOf && (
                                <Tag closable onClose={() => drop("asOf")} className="!me-0">
                                    {t("chat.asOf", { date: format.day(hints.asOf) })}
                                </Tag>
                            )}
                            {hints.note && (
                                <Tag closable onClose={() => drop("note")} className="!me-0 max-w-72 inline-flex items-center">
                                    <span dir="auto" className="truncate" title={hints.note}>
                                        {t("chat.hints.noteSaid")}: {hints.note}
                                    </span>
                                </Tag>
                            )}
                        </div>
                    )}
                </div>
            )}
            <Sender
                value={draft}
                placeholder={t("chat.placeholder")}
                loading={busy}
                onChange={(value) => {
                    // "@" at the start of a word calls the picker; the sign is not part of the question.
                    if (value.length === draft.length + 1 && value.endsWith("@") && (value.length === 1 || /\s/.test(value[value.length - 2]!))) {
                        onDraft(value.slice(0, -1));
                        onPicker();
                        return;
                    }
                    onDraft(value);
                }}
                onSubmit={(question) => {
                    const trimmed = question.trim();
                    if (trimmed) onSubmit(trimmed);
                }}
                prefix={
                    <div className="flex items-center gap-1">
                        <Tooltip title={t("chat.picker.open")}>
                            <Button type="text" icon={<PaperClipOutlined />} disabled={references.length >= SOURCES_MAX} onClick={onPicker} aria-label={t("chat.picker.open")} />
                        </Tooltip>
                        <Badge count={count(hints)} size="small" offset={[-4, 4]}>
                            <Popover
                                trigger="click"
                                placement="topLeft"
                                open={hinting}
                                onOpenChange={setHinting}
                                title={t("chat.hints.title")}
                                content={<HintsForm hints={hints} onHints={onHints} onStanding={onStanding ? () => { onStanding(); setHinting(false); } : undefined} />}
                            >
                                <Button type="text" icon={<ControlOutlined />} aria-label={t("chat.hints.title")} title={t("chat.hints.title")} />
                            </Popover>
                        </Badge>
                    </div>
                }
            />
        </div>
    );
}
