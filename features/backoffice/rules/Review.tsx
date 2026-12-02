// The rule companion, read: the LegalRuleML document exactly as stored (there is no renderer
// for companions yet — the reading IS the document, monospaced), the gate's verdict beside it,
// and its own gate: download as `application/legalruleml+xml`, share by URL, walk to the act it
// interprets. One of the three faces of a text's review screen.
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Space, Spin, Tag, Tooltip, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { API } from "../../../services/api";
import type { Rule } from "./index";

function suffix(language: string, number: string, position: string | number): string {
    return `${encodeURIComponent(language)}/${encodeURIComponent(number)}/${encodeURIComponent(String(position))}`;
}

export default function Review(properties: { language: string; number: string; position: string | number; rule: Rule }) {
    const { t } = useTranslation();
    const [, setSearchParameters] = useSearchParams();
    const { language, number, position, rule } = properties;
    const attributes = rule.attributes;

    const document = useQuery({
        queryKey: ["rule", language, number, String(position), "xml"],
        queryFn: async (): Promise<string> => {
            const response = await fetch(new URL(`/akns/${suffix(language, number, position)}/rules`, API))
            if (!response.ok) throw new Error(t("backoffice.rules.loadFailed", { status: response.status }))
            return response.text()
        },
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
    })

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Tooltip title={t("backoffice.rules.schemaExplains")}>
                    <Tag color={attributes.valid ? "green" : "red"}>{attributes.valid ? t("act.gate.valid") : t("act.gate.invalid")}</Tag>
                </Tooltip>
                <Tooltip title={t("backoffice.rules.groundedExplains")}>
                    <Tag color={attributes.grounded ? "green" : "orange"}>{t("backoffice.rules.grounded")}</Tag>
                </Tooltip>
                <Tooltip title={t("backoffice.rules.confinedExplains")}>
                    <Tag color={attributes.confined ? "green" : "orange"}>{t("backoffice.rules.confined")}</Tag>
                </Tooltip>
                <Space wrap>
                    <Tooltip title={t("backoffice.rules.obligations")}>
                        <Tag color="blue">{attributes.obligations}</Tag>
                    </Tooltip>
                    <Tooltip title={t("backoffice.rules.permissions")}>
                        <Tag color="green">{attributes.permissions}</Tag>
                    </Tooltip>
                    <Tooltip title={t("backoffice.rules.prohibitions")}>
                        <Tag color="red">{attributes.prohibitions}</Tag>
                    </Tooltip>
                    <Typography.Text type="secondary">· {t("backoffice.rules.templates", { count: attributes.documents })}</Typography.Text>
                    <Typography.Text type="secondary">· {t("backoffice.rules.convertedBy")}: {attributes.source}</Typography.Text>
                </Space>
                <Space wrap className="ms-auto">
                    <Button onClick={() => void navigator.clipboard.writeText(window.location.href)}>{t("act.share")}</Button>
                    <Button href={new URL(`/akns/${suffix(language, number, position)}/rules`, API).toString()} target="_blank" rel="noopener noreferrer" download>
                        {t("backoffice.rules.download")}
                    </Button>
                    <Button onClick={() => setSearchParameters({ view: "akn" })}>{t("act.akomaNtoso")}</Button>
                </Space>
            </div>
            {document.isPending ? (
                <Space className="my-8">
                    <Spin />
                </Space>
            ) : document.isError ? (
                <Alert type="error" showIcon message={(document.error as Error).message} />
            ) : (
                <pre dir="ltr" className="h-[60vh] overflow-auto border border-neutral-200 p-4 text-xs leading-5 whitespace-pre-wrap">
                    {document.data}
                </pre>
            )}
        </div>
    )
}
