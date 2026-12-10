import { Input, Modal, Tag } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { entrySource, useTexts } from "./Picker";
import type { Target } from "./workbench";

// The command palette (⌘K / Ctrl+K): the workbench from the keyboard. Its own commands, the
// dossiers and conversations to switch to, the tabs open in the reader - and, past a few typed
// letters, the texts of the corpus themselves, opened in the reader.

export interface Command {
    key: string;
    // What kind of thing it is, said beside it.
    group: string;
    label: string;
    run: () => void;
}

export default function Palette({ open, onClose, commands, onOpen }: { open: boolean; onClose: () => void; commands: Command[]; onOpen: (target: Target) => void }) {
    const { t } = useTranslation();
    const [typed, setTyped] = useState("");
    const [at, setAt] = useState(0);
    const texts = useTexts(open ? typed : "", "all", 6);

    useEffect(() => {
        if (open) {
            setTyped("");
            setAt(0);
        }
    }, [open]);

    const rows = useMemo(() => {
        const sought = typed.trim().toLowerCase();
        const matching = sought ? commands.filter((command) => `${command.group} ${command.label}`.toLowerCase().includes(sought)) : commands;
        const found: Command[] =
            sought.length >= 2
                ? (texts.data?.data ?? []).map((entry) => ({
                      key: `text:${entry.id}`,
                      group: t("chat.palette.text"),
                      label: entry.attributes.title ?? `${entry.attributes.issue} · ${entry.attributes.position}`,
                      run: () => onOpen({ ...entrySource(entry), title: entry.attributes.title }),
                  }))
                : [];
        return [...matching, ...found];
    }, [typed, commands, texts.data, onOpen, t]);

    const current = Math.min(at, Math.max(0, rows.length - 1));
    const run = (command: Command | undefined) => {
        if (!command) return;
        onClose();
        command.run();
    };

    return (
        <Modal open={open} onCancel={onClose} footer={null} closable={false} destroyOnHidden width={600} styles={{ body: { padding: 0 } }}>
            <div className="flex flex-col gap-2">
                <Input
                    autoFocus
                    size="large"
                    variant="borderless"
                    placeholder={t("chat.palette.placeholder")}
                    value={typed}
                    onChange={(event) => {
                        setTyped(event.target.value);
                        setAt(0);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setAt(Math.min(current + 1, rows.length - 1));
                        } else if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setAt(Math.max(current - 1, 0));
                        } else if (event.key === "Enter") {
                            event.preventDefault();
                            run(rows[current]);
                        }
                    }}
                />
                <ul role="listbox" className="list-none p-0 m-0 max-h-[50vh] overflow-y-auto flex flex-col border-t border-[var(--line)] pt-2">
                    {rows.length === 0 ? (
                        <li className="px-3 py-2 text-sm text-[var(--muted)]">{t("chat.palette.none")}</li>
                    ) : (
                        rows.map((command, index) => (
                            <li
                                key={command.key}
                                role="option"
                                aria-selected={index === current}
                                ref={index === current ? (element) => element?.scrollIntoView({ block: "nearest" }) : undefined}
                                className={`px-3 py-2 rounded cursor-pointer flex items-center gap-2 ${index === current ? "bg-[var(--accent-soft)]" : ""}`}
                                onMouseEnter={() => setAt(index)}
                                onClick={() => run(command)}
                            >
                                <Tag className="!me-0 shrink-0">{command.group}</Tag>
                                <span dir="auto" className="text-sm truncate">
                                    {command.label}
                                </span>
                            </li>
                        ))
                    )}
                </ul>
            </div>
        </Modal>
    );
}
