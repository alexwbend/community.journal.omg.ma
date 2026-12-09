import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Mark } from "../../components/shell/Brand";
import TopBar from "../../components/shell/TopBar";

// The site's own pages (landing, research, chat) under the platform's one bar, and the footer back
// to omg.ma. `wide` lets a page use the width (the chat's two panes).
export default function Layout({ children, wide }: { children: ReactNode; wide?: boolean }) {
    return (
        <div className="min-h-screen flex flex-col">
            <TopBar />
            <main className={`grow w-full ${wide ? "max-w-7xl" : "max-w-5xl"} mx-auto px-4 md:px-6 py-10 flex flex-col gap-10`}>{children}</main>
            <Footer />
        </div>
    );
}

export function Footer() {
    const { t } = useTranslation();
    return (
        <footer className="border-t border-[var(--line)] bg-[var(--surface)]">
            <div className="max-w-5xl mx-auto px-4 md:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-sm text-[var(--muted)]">
                <a href="https://omg.ma" className="inline-flex items-center gap-2 !text-[var(--muted)] hover:!text-[var(--ink)]">
                    <Mark size={18} />
                    {t("common.omg")}
                </a>
                <span>{t("shell.tagline")}</span>
            </div>
        </footer>
    );
}
