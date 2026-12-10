// The registry at a glance, for the backoffice home: AKN types by status, each cell a link to the
// registry section filtered to it.
import { Alert, Skeleton } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../../services/i18n/format";
import { STATUSES, STATUS_COLORS, TYPES, UNKNOWN, registryPath, useCounts } from "./data";

const DOT: Record<string, string> = { green: "var(--valid)", orange: "var(--warn)", red: "var(--fail)" };

export default function Overview() {
    const { t } = useTranslation();
    const format = useFormat();
    const counts = useCounts();
    if (counts.isError) return <Alert type="error" showIcon message={(counts.error as Error).message} />;
    if (!counts.data) return <Skeleton active paragraph={{ rows: 4 }} />;

    const cells = new Map<string, number>();
    for (const row of counts.data.rows) {
        const key = `${row.documentType ?? UNKNOWN}/${row.status}`;
        cells.set(key, (cells.get(key) ?? 0) + row.count);
    }
    const spine = counts.data.spine;
    const types = [...TYPES, UNKNOWN].filter((type) => STATUSES.some((status) => cells.has(`${type}/${status}`)));
    const total = (type: string) => STATUSES.reduce((sum, status) => sum + (cells.get(`${type}/${status}`) ?? 0), 0);

    return (
        <section className="flex flex-col gap-3 max-w-4xl rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="m-0 text-base font-semibold">
                    <Link to="/backoffice/registry">{t("backoffice.registry.heading")}</Link>
                </h2>
                <span className="text-[var(--muted)] text-sm">{t("backoffice.registry.overview")}</span>
            </div>
            <div className="overflow-x-auto">
            <table className="text-sm border-collapse w-full">
                <thead>
                    <tr className="border-b border-[var(--line)]">
                        <th className="py-2 pe-4 text-start font-normal text-[var(--muted)]">{t("backoffice.registry.columns.type")}</th>
                        {STATUSES.map((status) => (
                            <th key={status} className="py-2 px-2 text-end font-normal text-[var(--muted)] whitespace-nowrap">
                                <span className="inline-block size-2 rounded-full me-1" style={{ background: DOT[STATUS_COLORS[status] ?? ""] }} />
                                {t(`backoffice.registry.status.${status}`)}
                            </th>
                        ))}
                        <th className="py-2 ps-2 text-end font-normal text-[var(--muted)]">{t("backoffice.registry.all")}</th>
                    </tr>
                </thead>
                <tbody>
                    {types.map((type) => (
                        <tr key={type} className="border-b border-[var(--line)] last:border-b-0">
                            <td className="py-2 pe-4">{t(`backoffice.registry.types.${type}`, type)}</td>
                            {STATUSES.map((status) => {
                                const count = cells.get(`${type}/${status}`);
                                return (
                                    <td key={status} className="py-2 px-2 text-end tabular-nums">
                                        {count ? <Link to={registryPath({ type, status })}>{format.number(count)}</Link> : <span className="text-[var(--line)]">·</span>}
                                    </td>
                                );
                            })}
                            <td className="py-2 ps-2 text-end tabular-nums">
                                <Link to={registryPath({ type })}>{format.number(total(type))}</Link>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            </div>
            {spine && (
                <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-[var(--line)] pt-3 text-sm text-[var(--muted)]">
                    <Link to="/backoffice/registry?view=works" className="font-medium">
                        {t("backoffice.registry.works.heading")}
                    </Link>
                    <span>
                        {t("backoffice.registry.spine.works")} <strong className="tabular-nums text-[var(--ink)]">{format.number(spine.works)}</strong>
                    </span>
                    <span>
                        {t("backoffice.registry.spine.expressions")} <strong className="tabular-nums text-[var(--ink)]">{format.number(spine.expressions)}</strong>
                    </span>
                    <span>
                        {t("backoffice.registry.spine.manifestations")} <strong className="tabular-nums text-[var(--ink)]">{format.number(spine.manifestations)}</strong>
                    </span>
                </div>
            )}
        </section>
    );
}
