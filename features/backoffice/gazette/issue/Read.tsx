import { defineCustomElement as defineAkomaNtoso } from "@lawsafrica/law-widgets/dist/components/la-akoma-ntoso";
import { defineCustomElement as defineTableOfContents } from "@lawsafrica/law-widgets/dist/components/la-table-of-contents";
import { Alert, Input, Space, Spin } from "antd";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Center from "../../../../components/Center";
import { useAkn } from "./akn";
import type { TOCItem } from "./law-widgets";
import "./read.css";

defineAkomaNtoso();
defineTableOfContents();

// The table of contents, read from the rendered document itself: one item per text, linking to its section.
function contents(html: string): TOCItem[] {
    const document = new DOMParser().parseFromString(html, "text/html");
    return [...document.querySelectorAll<HTMLElement>("section.akn-component")].map((section) => ({
        id: section.id,
        href: `#${section.id}`,
        title: section.querySelector(".akn-longTitle")?.textContent?.replace(/\s+/g, " ").trim() || section.id,
        children: [],
    }));
}

// The issue as a document: its texts listed beside it, rendered from Akoma Ntoso with <la-akoma-ntoso>.
export default function Read(properties: { language: string; number: string }) {
    const { t } = useTranslation();
    const query = useAkn(properties.language, properties.number);
    const [filter, setFilter] = useState("");
    const items = useMemo(() => (query.data ? contents(query.data.html) : []), [query.data]);
    const expression = useMemo(
        () => query.data?.xml.match(/<FRBRExpression>[\s\S]*?<FRBRuri value="([^"]+)"/)?.[1],
        [query.data],
    );

    if (query.isPending) {
        return (
            <Center>
                <Space>
                    <Spin />
                    {t("backoffice.issue.transforming")}
                </Space>
            </Center>
        );
    }
    if (query.isError) return <Alert type="error" showIcon message={query.error.message} />;

    return (
        <div className="flex gap-6 h-[calc(100vh-10rem)]" dir="rtl">
            <aside className="w-80 shrink-0 flex flex-col gap-3">
                <Input.Search
                    placeholder={t("backoffice.issue.searchTexts")}
                    allowClear
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                />
                <div className="overflow-auto grow">
                    <la-table-of-contents className="gazette-toc" items={items} titleFilter={filter} />
                </div>
            </aside>
            <div className="overflow-auto grow">
                <la-akoma-ntoso
                    className="block max-w-3xl mx-auto px-6"
                    frbr-expression-uri={expression}
                    dangerouslySetInnerHTML={{ __html: query.data.html }}
                />
            </div>
        </div>
    );
}
