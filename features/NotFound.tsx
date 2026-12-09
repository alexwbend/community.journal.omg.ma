import { Button, Result } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import TopBar from "../components/shell/TopBar";

export default function NotFound() {
    const { t } = useTranslation();
    return (
        <div className="min-h-screen flex flex-col">
            <TopBar />
            <main className="grow flex items-center justify-center p-6">
                <Result
                    status="404"
                    title="404"
                    subTitle={t("notFound.message")}
                    extra={<Link to="/"><Button type="primary">{t("notFound.home")}</Button></Link>}
                />
            </main>
        </div>
    );
}
