// The registry at a glance, for the backoffice home: AKN types by status, each cell a link to the
// registry section filtered to it.
import { Alert, Skeleton } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { STATUSES, STATUS_COLORS, TYPES, UNKNOWN, registryPath, useCounts } from "./data";

const DOT: Record<string, string> = { green: "#52c41a", orange: "#fa8c16", red: "#f5222d" };

export default function Overview() {
    const { t } = useTranslation();
    const format = useFormat();
    const counts = useCounts();
    if (counts.isError) return <Alert type="error" showIcon message={(counts.error as Error).message} />;
    if (!counts.data) return <Skeleton active paragraph={{ rows: 4 }} />;

    const cells = new Map<string, number>();
    for (const row of counts.data) {
        const key = `${row.documentType ?? UNKNOWN}/${row.status}`;
        cells.set(key, (cells.get(key) ?? 0) + row.count);
    }
    const types = [...TYPES, UNKNOWN].filter((type) => STATUSES.some((status) => cells.has(`${type}/${status}`)));
    const total = (type: string) => STATUSES.reduce((sum, status) => sum + (cells.get(`${type}/${status}`) ?? 0), 0);

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-4 max-w-3xl">
                <h2 className="text-lg">
                    <Link to="/backoffice/registry">{t("backoffice.registry.heading")}</Link>
                </h2>
                <span className="text-neutral-500 text-sm">{t("backoffice.registry.overview")}</span>
            </div>
            <table className="text-sm border-collapse w-full max-w-3xl">
                <thead>
                    <tr className="border-b border-neutral-300">
                        <th className="py-1 pe-4 text-start font-normal">{t("backoffice.registry.columns.type")}</th>
                        {STATUSES.map((status) => (
                            <th key={status} className="py-1 px-2 text-end font-normal">
                                <span className="inline-block size-2 rounded-full me-1" style={{ background: DOT[STATUS_COLORS[status] ?? ""] }} />
                                {t(`backoffice.registry.status.${status}`)}
                            </th>
                        ))}
                        <th className="py-1 ps-2 text-end font-normal">{t("backoffice.registry.all")}</th>
                    </tr>
                </thead>
                <tbody>
                    {types.map((type) => (
                        <tr key={type} className="border-b border-neutral-100">
                            <td className="py-1 pe-4">{t(`backoffice.registry.types.${type}`, type)}</td>
                            {STATUSES.map((status) => {
                                const count = cells.get(`${type}/${status}`);
                                return (
                                    <td key={status} className="py-1 px-2 text-end tabular-nums">
                                        {count ? <Link to={registryPath({ type, status })}>{format.number(count)}</Link> : <span className="text-neutral-300">·</span>}
                                    </td>
                                );
                            })}
                            <td className="py-1 ps-2 text-end tabular-nums">
                                <Link to={registryPath({ type })}>{format.number(total(type))}</Link>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
