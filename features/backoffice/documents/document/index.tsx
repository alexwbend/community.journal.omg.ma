import { API } from "../../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { Button, Tabs } from "antd";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import Preview from "./Preview";

export default function Document() {
    const { t } = useTranslation();
    const parameters = useParams();

    const query = useQuery({
        queryKey: ["documents"],
        queryFn: () =>
            fetch(
                new URL(`/document/${parameters.identifier}`, API),
            ).then((response) => response.json()),
    });

    return (
        <div className="flex flex-col gap-4">
            <header className="flex items-center justify-between">
                <h1>{query.data.identifier}</h1>
                <div>
                    <Button type="primary">{t("backoffice.documents.digitize")}</Button>
                </div>
            </header>
            <Tabs
                items={[
                    {
                        key: "preview",
                        label: t("backoffice.documents.preview"),
                        children: <Preview document={query.data} />
                    },
                    {
                        key: "xml",
                        label: t("backoffice.documents.xml"),
                    },
                    {
                        key: "details",
                        label: t("backoffice.documents.details"),
                    },
                ]}
            />
        </div>
    );
}
