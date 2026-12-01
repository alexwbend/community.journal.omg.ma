import { useTranslation } from "react-i18next";

export default function Explorer() {
    const { t } = useTranslation();
    return <p>{t("explorer.comingSoon")}</p>;
}
