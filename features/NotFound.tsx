import Unavailable from "../components/Unavailable";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import TopBar from "../components/shell/TopBar";

export default function NotFound() {
    const { t } = useTranslation();
    return (
        <div className="min-h-screen flex flex-col">
            <TopBar />
            <main className="grow flex items-center justify-center p-6">
                <Unavailable
                    label="404"
                    title={t("notFound.message")}
                    extra={<Link to="/">{t("notFound.home")}</Link>}
                />
            </main>
        </div>
    );
}
