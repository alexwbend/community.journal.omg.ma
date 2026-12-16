import { useQuery } from "@tanstack/react-query";
import { Card, Tag } from "antd";
import { useTranslation } from "react-i18next";
import { API } from "../../services/api";
import { useFormat } from "../../services/i18n/format";
import Layout from "../site/Layout";
import PageHeader from "../../components/PageHeader";

// The corpus datasets (services/datasets): immutable versions of the tables, with a manifest
// (row counts, checksums, public URLs, a changelog). Deliberately plain JSON at /dataset, not
// JSON:API, so this reads it directly.
interface TableEntry {
    name: string;
    file: string;
    url: string;
    rows: number;
    bytes: number;
    sha256: string;
    timestamp: string | null;
}

interface Changes {
    from: string;
    to: string;
    file: string;
    url: string;
    rows: number;
    bytes: number;
    sha256: string;
}

interface Manifest {
    version: string;
    createdAt: string;
    asOf: string;
    format: string;
    tables: TableEntry[];
    totalRows: number;
    totalBytes: number;
    changes: Changes | null;
}

async function dataset(): Promise<Manifest | null> {
    const response = await fetch(new URL("/dataset", API));
    if (response.status === 404) return null;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load the dataset: ${response.status}`);
    return body as Manifest;
}

function bytes(value: number): string {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let size = value;
    let unit = 0;
    while (size >= 1000 && unit < units.length - 1) {
        size /= 1000;
        unit += 1;
    }
    return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function Figure({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex flex-col gap-1">
            <span className="tabular-nums font-semibold leading-none text-2xl">{value}</span>
            <span style={{ color: "var(--muted)" }}>{label}</span>
        </div>
    );
}

export default function Datasets() {
    const { t } = useTranslation();
    const format = useFormat();
    const query = useQuery({ queryKey: ["datasets", "latest"], queryFn: dataset, retry: false });

    let body;
    if (query.isPending) {
        body = <p style={{ color: "var(--muted)" }}>{t("datasets.loading")}</p>;
    } else if (query.isError) {
        body = <p style={{ color: "var(--fail)" }}>{t("datasets.unavailable")}</p>;
    } else if (!query.data) {
        body = <p style={{ color: "var(--muted)" }}>{t("datasets.none")}</p>;
    } else {
        const manifest = query.data;
        body = (
            <div className="flex flex-col gap-8">
                <Card
                    title={<span className="font-mono" dir="ltr">{manifest.version}</span>}
                    extra={<Tag>{manifest.format}</Tag>}
                >
                    <div className="flex flex-wrap gap-x-12 gap-y-6">
                        <Figure label={t("datasets.asOf")} value={format.moment(manifest.asOf)} />
                        <Figure label={t("datasets.published")} value={format.moment(manifest.createdAt)} />
                        <Figure label={t("datasets.rows")} value={format.number(manifest.totalRows)} />
                        <Figure label={t("datasets.size")} value={bytes(manifest.totalBytes)} />
                    </div>
                    {manifest.changes && (
                        <p className="mt-6 mb-0" style={{ color: "var(--muted)" }}>
                            {t("datasets.changes", { from: manifest.changes.from, rows: format.number(manifest.changes.rows) })}{" "}
                            <a href={`${API}/dataset/${manifest.version}/${manifest.changes.file.split("/").pop()}`} dir="ltr">{manifest.changes.file}</a>
                        </p>
                    )}
                </Card>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                        <thead>
                            <tr className="text-start" style={{ color: "var(--muted)" }}>
                                <th className="text-start font-medium py-2 pe-4 border-b border-[var(--line)]">{t("datasets.table")}</th>
                                <th className="text-end font-medium py-2 px-4 border-b border-[var(--line)]">{t("datasets.rows")}</th>
                                <th className="text-end font-medium py-2 px-4 border-b border-[var(--line)]">{t("datasets.size")}</th>
                                <th className="text-start font-medium py-2 px-4 border-b border-[var(--line)]">{t("datasets.checksum")}</th>
                                <th className="text-start font-medium py-2 ps-4 border-b border-[var(--line)]">{t("datasets.download")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {manifest.tables.map((table) => (
                                <tr key={table.name}>
                                    <td className="py-2 pe-4 border-b border-[var(--line)] font-mono" dir="ltr">{table.name}</td>
                                    <td className="py-2 px-4 border-b border-[var(--line)] text-end tabular-nums">{format.number(table.rows)}</td>
                                    <td className="py-2 px-4 border-b border-[var(--line)] text-end tabular-nums">{bytes(table.bytes)}</td>
                                    <td className="py-2 px-4 border-b border-[var(--line)] font-mono text-xs" dir="ltr" title={table.sha256}>{table.sha256.slice(0, 12)}</td>
                                    <td className="py-2 ps-4 border-b border-[var(--line)]"><a href={`${API}/dataset/${manifest.version}/${table.file}`} dir="ltr">{table.file}</a></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <p className="m-0 max-w-3xl" style={{ color: "var(--muted)" }}>{t("datasets.how")}</p>
            </div>
        );
    }

    return (
        <Layout>
            <PageHeader size="hero" title={t("datasets.heading")} description={t("datasets.lead")} />
            {body}
        </Layout>
    );
}
