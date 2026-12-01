import { useTranslation } from "react-i18next";

export default function Preview(properties: {
    document: { url?: string } | null | undefined
}) {
    const { t } = useTranslation();
    return (
        <div className="h-[calc(100vh-10rem)]">
            <iframe
                src={properties.document.url}
                title={t("backoffice.documents.previewTitle")}
                className="w-full h-full border-none"
            />
        </div>
    );
}