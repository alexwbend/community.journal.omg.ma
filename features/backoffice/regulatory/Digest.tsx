// The digest: what changed in a window, per portal, over the documents that match the
// organization's watchlists (every document while it has none), with the CSV export beside it.
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Empty, List, Select, Statistic } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import { digest, exportCsv } from "./api";

const WINDOWS = [7, 30, 90] as const;

export default function Digest({ token, slug }: { token: string; slug: string }) {
    const { t } = useTranslation();
    const format = useFormat();
    const [days, setDays] = useState<number>(7);
    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState<string | null>(null);

    const report = useQuery({ queryKey: ["regulatory", "digest", slug, days], queryFn: () => digest(token, slug, days) });

    async function download() {
        setExporting(true);
        setExportError(null);
        try {
            await exportCsv(token, slug, days);
        } catch (error) {
            setExportError((error as Error).message);
        } finally {
            setExporting(false);
        }
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-3">
                <Select value={days} onChange={setDays} options={WINDOWS.map((value) => ({ value, label: t("backoffice.regulatory.digest.days", { days: value }) }))} style={{ minWidth: 180 }} />
                <Button onClick={download} loading={exporting}>
                    {t("backoffice.regulatory.digest.export")}
                </Button>
                {report.data && (
                    <span className="text-[var(--muted)]">
                        {t("backoffice.regulatory.digest.watchlists", { count: report.data.watchlists })}
                    </span>
                )}
            </div>

            {exportError && <Alert type="error" showIcon message={exportError} />}
            {report.isError && <Alert type="error" showIcon message={(report.error as Error).message} />}

            <div className="flex flex-wrap gap-4">
                {(report.data?.portals ?? []).map((portal) => (
                    <div key={portal.portal} className="border border-[var(--line)] rounded-[var(--radius)] p-4 min-w-56">
                        <div className="font-medium mb-2">{portal.portal}</div>
                        <div className="flex gap-6">
                            <Statistic title={t("backoffice.regulatory.digest.total")} value={portal.total} />
                            <Statistic title={t("backoffice.regulatory.digest.changed")} value={portal.changed} valueStyle={portal.changed ? { color: "var(--warn)" } : undefined} />
                        </div>
                        {portal.latest && (
                            <div className="text-xs text-[var(--muted)] mt-2">
                                {t("backoffice.regulatory.digest.latest")}: {format.day(portal.latest)}
                            </div>
                        )}
                    </div>
                ))}
                {report.data && report.data.portals.length === 0 && <Empty description={t("backoffice.regulatory.digest.empty")} />}
            </div>

            <List
                size="small"
                dataSource={report.data?.documents ?? []}
                renderItem={(document) => (
                    <List.Item>
                        <div className="flex flex-col gap-1">
                            <a href={document.url} target="_blank" rel="noopener noreferrer" dir="auto">
                                {document.title}
                            </a>
                            <span className="text-xs text-[var(--muted)]" dir="ltr">
                                {document.portal} · {document.date ? format.day(document.date) : "—"}
                            </span>
                        </div>
                    </List.Item>
                )}
            />
        </div>
    );
}
