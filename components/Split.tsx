// The source beside its reading, for review: on wide screens the source (the PDF) and the document
// side by side in a splitter — the PDF stays in view, one screen tall, while the document runs on
// the page's own scroll, so nothing is cropped and nothing scrolls inside a box; below it they stack,
// the source collapsible.
import { Collapse, Grid, Splitter } from "antd";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export default function Split(properties: { source: ReactNode; title: string; children: ReactNode }) {
    const { t } = useTranslation();
    const { source, title, children } = properties;
    const { lg } = Grid.useBreakpoint();

    if (!lg)
        return (
            <div className="flex flex-col gap-4 min-w-0">
                <Collapse
                    size="small"
                    items={[
                        {
                            key: "source",
                            label: `${title} · ${t("backoffice.texts.showSource")}`,
                            children: <div className="h-[70vh]">{source}</div>,
                        },
                    ]}
                />
                <div className="min-w-0">{children}</div>
            </div>
        );

    return (
        <Splitter styles={{ panel: { overflow: "visible" } }}>
            <Splitter.Panel defaultSize="42%" min="20%" max="70%" collapsible>
                {/* One screen tall, and pinned while the document goes by. */}
                <div className="sticky top-0 pe-2" style={{ height: "calc(100vh - 1.5rem)" }}>
                    {source}
                </div>
            </Splitter.Panel>
            <Splitter.Panel min="30%">
                <div className="ps-4 min-w-0">{children}</div>
            </Splitter.Panel>
        </Splitter>
    );
}
