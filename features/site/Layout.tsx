import { Button } from "antd";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import LanguageSwitcher from "../../components/LanguageSwitcher";
import { API } from "../../services/api";
import { useSession } from "../../services/identity";

// The site's own pages — the landing page and the research page — share one layout: the header
// under which the project presents itself, and the footer back to omg.ma. What is not the site's
// (the explorer, the backoffice) keeps its own.
export default function Layout({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    const { client, signedIn, backoffice } = useSession();

    return (
        <div className="min-h-screen flex flex-col">
            <header className="flex flex-wrap items-center justify-between gap-4 p-4 border-b border-neutral-200">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <span className="font-bold">journal.omg.ma</span>
                    <Link to="/explorer">{t("common.explorer")}</Link>
                    <Link to="/research">{t("common.research")}</Link>
                    {signedIn && <Link to="/chat">{t("common.chat")}</Link>}
                    {/* The api's Swagger UI (its /docs page); the raw /openapi.yaml stays for machines. */}
                    <a href={`${API}/docs`} target="_blank">{t("common.apiDocumentation")}</a>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                    <LanguageSwitcher />
                    {backoffice && <Link to="/backoffice">{t("common.backoffice")}</Link>}
                    {signedIn ? (
                        <Button onClick={() => client.logout({ redirectUri: window.location.origin })}>
                            {t("common.signOut")}
                        </Button>
                    ) : (
                        <Button onClick={() => client.login({ redirectUri: window.location.origin })}>
                            {t("common.signIn")}
                        </Button>
                    )}
                </div>
            </header>
            <main className="grow w-full max-w-5xl mx-auto px-4 py-10 flex flex-col gap-10">{children}</main>
            <footer className="p-4 border-t border-neutral-200 text-center text-neutral-500">
                <a href="https://omg.ma" className="text-inherit">{t("common.omg")}</a>
            </footer>
        </div>
    );
}
