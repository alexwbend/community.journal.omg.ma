import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, Input, Modal, Segmented, Spin, Tag } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Source } from "../../services/chat/scope";
import { useFormat } from "../../services/i18n/format";
import { useTypeName } from "../explorer/Entries";
import { get, type Collection, type Entry } from "../explorer/api";
import type { Target } from "./workbench";

// A text's own number ("2.23.700", "50-25", "63/ق/2021") is searched as a number; anything else
// is words of a title.
const NUMBER = /^[\d\s.\-/]+$/;

// The texts a few typed words find: by title, or by the text's own number.
export function useTexts(typed: string, language: "ar" | "fr" | "all", size = 10) {
    const sought = typed.trim();
    return useQuery({
        queryKey: ["chat", "texts", language, sought, size],
        enabled: sought.length >= 2,
        queryFn: () =>
            get<Collection<Entry>>("/entries", {
                ...(language === "all" ? {} : { "filter[language]": language }),
                ...(NUMBER.test(sought) ? { "filter[textNumber]": sought.replace(/\s+/g, "") } : { "filter[title]": sought }),
                "page[size]": String(size),
            }),
        placeholderData: keepPreviousData,
        staleTime: 5 * 60 * 1000,
    });
}

export const entrySource = (entry: Entry): Source => ({
    language: entry.attributes.language,
    issue: entry.attributes.issue,
    position: entry.attributes.position,
    title: entry.attributes.title,
    date: entry.attributes.date,
});

// The picker behind "@": find a text of the corpus by its title or its number, and reference it
// in the question - or open it in the reader first, to reference one article of it.
export default function Picker({
    open,
    onClose,
    onPick,
    onOpen,
    edition,
}: {
    open: boolean;
    onClose: () => void;
    onPick: (source: Source) => void;
    onOpen: (target: Target) => void;
    // The edition hint in force, when there is one: where the search starts.
    edition?: "ar" | "fr";
}) {
    const { t } = useTranslation();
    const format = useFormat();
    const typeName = useTypeName();
    const [typed, setTyped] = useState("");
    const [language, setLanguage] = useState<"ar" | "fr" | "all">(edition ?? "all");
    const found = useTexts(typed, language);

    useEffect(() => {
        if (open) {
            setTyped("");
            setLanguage(edition ?? "all");
        }
    }, [open, edition]);

    const rows = typed.trim().length >= 2 ? (found.data?.data ?? []) : [];

    return (
        <Modal open={open} onCancel={onClose} footer={null} title={t("chat.picker.title")} destroyOnHidden width={640}>
            <div className="flex flex-col gap-3">
                <Input
                    autoFocus
                    allowClear
                    size="large"
                    placeholder={t("chat.picker.placeholder")}
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    onPressEnter={() => {
                        const first = rows[0];
                        if (first) {
                            onPick(entrySource(first));
                            onClose();
                        }
                    }}
                />
                <Segmented
                    size="small"
                    className="self-start"
                    value={language}
                    onChange={(value) => setLanguage(value as "ar" | "fr" | "all")}
                    options={[
                        { value: "all", label: t("chat.picker.allEditions") },
                        { value: "ar", label: t("common.editions.ar") },
                        { value: "fr", label: t("common.editions.fr") },
                    ]}
                />
                <div className="min-h-48 max-h-[50vh] overflow-y-auto flex flex-col gap-1">
                    {typed.trim().length < 2 ? (
                        <p className="text-sm text-[var(--muted)] m-0">{t("chat.picker.help")}</p>
                    ) : found.isPending ? (
                        <Spin size="small" />
                    ) : found.isError ? (
                        <p className="text-sm text-[var(--fail)] m-0">{found.error.message}</p>
                    ) : rows.length === 0 ? (
                        <p className="text-sm text-[var(--muted)] m-0">{t("chat.picker.none")}</p>
                    ) : (
                        rows.map((entry) => {
                            const source = entrySource(entry);
                            return (
                                <div key={entry.id} className="border border-[var(--line)] rounded px-3 py-2 flex items-start gap-3">
                                    <button
                                        type="button"
                                        className="grow min-w-0 text-start bg-transparent border-0 p-0 cursor-pointer text-inherit"
                                        onClick={() => {
                                            onPick(source);
                                            onClose();
                                        }}
                                    >
                                        <div dir="auto" className="text-sm line-clamp-2">
                                            {entry.attributes.title ?? t("chat.untitled")}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)] mt-1">
                                            <Tag className="!me-0">{typeName(entry.attributes.type)}</Tag>
                                            {entry.attributes.textNumber && <span dir="ltr">{entry.attributes.textNumber}</span>}
                                            {entry.attributes.date && <span>{format.day(entry.attributes.date)}</span>}
                                            <span>
                                                {t("explorer.issueNumber", { number: entry.attributes.issue })} · {entry.attributes.language}
                                            </span>
                                        </div>
                                    </button>
                                    <Button
                                        size="small"
                                        type="text"
                                        onClick={() => {
                                            onOpen({ ...source, title: source.title ?? null });
                                            onClose();
                                        }}
                                    >
                                        {t("chat.picker.read")}
                                    </Button>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </Modal>
    );
}
