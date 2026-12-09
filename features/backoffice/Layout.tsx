import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import LanguageSwitcher from "../../components/LanguageSwitcher";

export default function Layout() {
    const { t } = useTranslation();
    return (
        <div className="flex h-screen">
            <div className="w-64 shrink-0 bg-[var(--sunken)] border-e border-[var(--line)] flex flex-col gap-4 justify-center p-4">
                <Link to="/backoffice/registry">
                    {t("backoffice.menu.registry")}
                </Link>
                <Link to="/backoffice/gazette">
                    {t("backoffice.menu.gazette")}
                </Link>
                <Link to="/backoffice/entries">
                    {t("backoffice.menu.entries")}
                </Link>
                <Link to="/backoffice/texts">
                    {t("backoffice.menu.texts")}
                </Link>
                <Link to="/backoffice/akns">
                    {t("backoffice.menu.akns")}
                </Link>
                <Link to="/backoffice/ontology">
                    {t("backoffice.menu.ontology")}
                </Link>
                <Link to="/backoffice/rules">
                    {t("backoffice.menu.rules")}
                </Link>
                <Link to="/backoffice/pipeline">
                    {t("backoffice.menu.pipeline")}
                </Link>
                <Link to="/backoffice/flags">
                    {t("backoffice.menu.flags")}
                </Link>
                <Link to="/backoffice/research">
                    {t("backoffice.menu.research")}
                </Link>
                <LanguageSwitcher />
            </div>
            <div className="p-4 grow min-w-0 overflow-auto">
                <Outlet />
            </div>
        </div>
    );
}
