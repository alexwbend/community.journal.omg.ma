// The act face of a text, for both interfaces: the Akoma Ntoso document rendered with the
// Laws.Africa component (the html from /akns/…/akn.html, the same stylesheet the issue transform
// serves), the mechanical gate as trust beside it, and the act's own travel kit — download (the
// stored document, or its rendering), share (this view's URL, its fragment riding any eId anchor).
import { defineCustomElement as defineAkomaNtoso } from "@lawsafrica/law-widgets/dist/components/la-akoma-ntoso";
import { Alert, Button, Space, Spin, Tag, Tooltip, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { API } from "../services/api";

defineAkomaNtoso();

// What the text's relationship to its act carries (resources/texts.ts): the gate's verdict and
// who converted it. Nothing else distinguishes the act from its text.
export interface ActMeta {
    valid: boolean;
    fidelity: number;
    precision: number;
    source: string;
}

export function actSuffix(language: string, number: string, position: string | number): string {
    return `${encodeURIComponent(language)}/${encodeURIComponent(number)}/${encodeURIComponent(String(position))}`;
}

export default function Act(properties: { language: string; number: string; position: string | number; meta: ActMeta }) {
    const { t } = useTranslation();
    const { language, number, position, meta } = properties;
    const suffix = actSuffix(language, number, position);

    const html = useQuery({
        queryKey: ["act", language, number, String(position), "html"],
        queryFn: async (): Promise<string> => {
            const response = await fetch(new URL(`/akns/${suffix}/akn.html`, API));
            if (!response.ok) throw new Error(t("act.loadFailed", { status: response.status }));
            return response.text();
        },
        staleTime: 60 * 60 * 1000,
        retry: false,
    });

    // A shared address may carry an eId anchor (#art_3): the document mounts after this page,
    // so the browser's own jump happens too early — take it once the document is in.
    useEffect(() => {
        if (!html.isSuccess || !window.location.hash) return;
        document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
    }, [html.isSuccess]);

    if (html.isPending)
        return (
            <Space className="my-8">
                <Spin />
            </Space>
        );
    if (html.isError) return <Alert type="error" showIcon message={html.error.message} />;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Tooltip title={t("act.gate.explains")}>
                    <Tag color={meta.valid ? "green" : "red"}>{meta.valid ? t("act.gate.valid") : t("act.gate.invalid")}</Tag>
                </Tooltip>
                <Tag>
                    {t("act.gate.fidelity")}: {meta.fidelity}%
                </Tag>
                <Tag>
                    {t("act.gate.precision")}: {meta.precision}%
                </Tag>
                <Typography.Text type="secondary">{t("act.gate.source", { source: meta.source })}</Typography.Text>
                <Space wrap className="ms-auto">
                    <Button
                        onClick={() => {
                            void navigator.clipboard.writeText(window.location.href);
                        }}
                    >
                        {t("act.share")}
                    </Button>
                    <Button href={new URL(`/akns/${suffix}/xml`, API).toString()} target="_blank" rel="noopener noreferrer" download>
                        {t("act.downloadXml")}
                    </Button>
                    <Button href={new URL(`/akns/${suffix}/akn.html`, API).toString()} target="_blank" rel="noopener noreferrer">
                        {t("act.downloadHtml")}
                    </Button>
                </Space>
            </div>
            <la-akoma-ntoso className="block max-w-3xl mx-auto px-6" dangerouslySetInnerHTML={{ __html: html.data }} />
        </div>
    );
}
