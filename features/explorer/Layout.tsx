import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { Link, Outlet, useLocation } from "react-router";
import LanguageSwitcher from "../../components/LanguageSwitcher";
import { useSession } from "../../services/identity";

export default function Layout() {
    const { t } = useTranslation();
    const { client, identity, signedIn, backoffice } = useSession();
    const location = useLocation();
    const name = (identity as { name?: string; preferred_username?: string } | null | undefined);

    return (
        <div className="min-h-screen flex flex-col">
            <header className="flex flex-wrap items-center justify-between gap-4 p-4 border-b border-neutral-200">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <span className="font-bold">journal.omg.ma</span>
                    <Link to="/">{t("common.home")}</Link>
                    <Link to="/explorer">{t("common.explorer")}</Link>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                    <LanguageSwitcher />
                    {backoffice && <Link to="/backoffice">{t("common.backoffice")}</Link>}
                    {signedIn ? (
                        <>
                            <span>{name?.name ?? name?.preferred_username}</span>
                            <Button onClick={() => client.logout({ redirectUri: window.location.origin })}>
                                {t("common.signOut")}
                            </Button>
                        </>
                    ) : (
                        <Button onClick={() => client.login({ redirectUri: window.location.origin + location.pathname + location.search })}>
                            {t("common.signIn")}
                        </Button>
                    )}
                </div>
            </header>
            <main className="p-4 grow">
                <Outlet />
            </main>
        </div>
    );
}
