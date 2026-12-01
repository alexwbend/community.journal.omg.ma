import { API } from "../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Empty } from "antd";
import Document from "./document";
import Center from "../../../components/Center";
import Create from "./Create";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

function Thumbnail(properties: { document: unknown }) {
    return (
        <Link to={`/backoffice/documents/${(properties.document as { identifier: number }).identifier}`}>
            <Card className="w-60">
                <a
                    href={(properties.document as { url: string }).url}
                    target="_blank"
                    rel="noopener noreferrer"
                >url</a>
            </Card>
        </Link>
    );
}

export default function Documents() {
    const { t } = useTranslation();
    const query = useQuery({
        queryKey: ["documents"],
        queryFn: () =>
            fetch(new URL("/document", API)).then((response) =>
                response.json(),
            ),
    });

    return (
        <div className="h-full flex flex-col gap-8">
            <div className="flex items-center justify-between">
                <h1 className="text-xl">{t("backoffice.documents.title")}</h1>
                <Create />
            </div>
            <div className="flex flex-col gap-4 grow">
                {query.data?.length === 0 && (
                    <Center>
                        <Empty />
                    </Center>
                )}
                {query.data?.map((object: unknown, index: number) => (
                    <Thumbnail key={index} document={object} />
                ))}
            </div>
        </div>
    );
}
