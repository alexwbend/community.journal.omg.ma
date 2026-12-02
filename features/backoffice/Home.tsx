import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { API } from "../../services/api";

// The backoffice's front door. The corpus surfaces hang off the sidebar; the pipeline is not one
// of them — it lives in Dagu's own UI on the api's origin (resources/pipeline-ui.ts proxies it at
// /backoffice/pipeline, its subpath hosting keeping the paths the site already uses), so its link
// lives here. A new tab, because upstream X-Frame-Options: DENY forbids embedding the UI in a page,
// and behind Dagu's basic-auth prompt — the wall by choice: one shared operator, not users.
export default function Home() {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl">{t("backoffice.title")}</h1>
            <Button className="self-start" href={`${API}/backoffice/pipeline`} target="_blank">
                {t("backoffice.pipeline.orchestrator")}
            </Button>
        </div>
    );
}
