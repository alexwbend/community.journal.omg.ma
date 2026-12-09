import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { API } from "../../services/api";
import Overview from "./registry/Overview";

// The backoffice's front door. The corpus surfaces hang off the sidebar; the pipeline is not one
// of them — its report is (/backoffice/pipeline, the corpus read back as core's stages leave it:
// progress, blocks, the failures to tackle), and under it the orchestrator itself. Dagu's own UI
// lives on the api's origin (resources/pipeline-ui.ts proxies it at /backoffice/pipeline, its
// subpath hosting keeping the paths the site already uses): a new tab, because upstream
// X-Frame-Options: DENY forbids embedding the UI in a page, and behind Dagu's basic-auth prompt —
// the wall by choice: one shared operator, not users.
export default function Home() {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl">{t("backoffice.title")}</h1>
            <Overview />
            <div className="flex flex-wrap gap-2">
                <Link to="/backoffice/pipeline">
                    <Button>{t("backoffice.pipeline.report")}</Button>
                </Link>
                <Button href={`${API}/backoffice/pipeline`} target="_blank">
                    {t("backoffice.pipeline.orchestrator")}
                </Button>
            </div>
        </div>
    );
}
