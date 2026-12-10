import { Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import type { Report, Throughput as Flow } from "./report";

// The pipeline's throughput at a glance: what the stages finished hour by hour over the last
// day (the report's flow, summed stage by stage), the two day-sums and the trend between them,
// the hour in progress, and what stands queued or sits at the providers right now. The graph's
// sparklines stay per stage; this is the volume of the whole machine. PaceLine reads one stage
// the same way on its card, adding the hours its backlog takes to drain at the pace it kept over
// the last day. Pure arithmetic over the report, like the graph's layout: no state, no writes.

const DAY = 24;
const ARROWS = { up: "↑", down: "↓", flat: "→" } as const;
const TONES = { up: "text-[var(--valid)]", down: "text-[var(--warn)]", flat: "text-[var(--muted)]" } as const;

// A stage's pace now, out of its week of hourly finishes.
interface Pace {
    lastDay: number;
    trend: "up" | "down" | "flat";
    drainHours: number | null; // null when no backlog stands or nothing is moving
}

function paceOf(flow: Flow | undefined, backlog: number): Pace | null {
    if (!flow) return null;
    const perHour = flow.lastDay / DAY;
    return {
        lastDay: flow.lastDay,
        trend: flow.lastDay > flow.previousDay ? "up" : flow.lastDay < flow.previousDay ? "down" : "flat",
        drainHours: backlog > 0 && perHour > 0 ? backlog / perHour : null,
    };
}

export default function Throughput({ report }: { report: Report }) {
    const { t } = useTranslation();
    const format = useFormat();

    const stages = Object.values(report.stages);
    const flows = stages.map((stage) => report.flow.stages[stage.id]).filter((flow): flow is Flow => Boolean(flow));

    // The stages' weeks summed into one day: the last 24 buckets, oldest first.
    const hourly = new Array<number>(DAY).fill(0);
    let lastDay = 0;
    let previousDay = 0;
    let lastHour = 0;
    for (const flow of flows) {
        flow.hourly.slice(-DAY).forEach((count, index) => {
            hourly[index] = (hourly[index] ?? 0) + count;
        });
        lastDay += flow.lastDay;
        previousDay += flow.previousDay;
        lastHour += flow.hourly[flow.hourly.length - 1] ?? 0;
    }

    const trend = lastDay > previousDay ? "up" : lastDay < previousDay ? "down" : "flat";
    const change = previousDay > 0 ? Math.round(((lastDay - previousDay) / previousDay) * 100) : null;
    const inflight = stages.reduce((total, stage) => total + stage.awaiting, 0);
    const queued = stages.reduce((total, stage) => total + stage.queue, 0);
    const max = Math.max(...hourly, 1);

    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-4">
                <h2 className="text-base">{t("backoffice.pipeline.throughput.heading")}</h2>
                <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.throughput.note")}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(lastDay)}</span> {t("backoffice.pipeline.throughput.day")}{" "}
                    <span className={TONES[trend]}>
                        {ARROWS[trend]}
                        {change !== null && ` ${format.number(Math.abs(change))}%`}
                    </span>
                </span>
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(lastHour)}</span> {t("backoffice.pipeline.throughput.hour")}
                </span>
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(inflight)}</span> {t("backoffice.pipeline.throughput.inflight")}
                </span>
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(queued)}</span> {t("backoffice.pipeline.throughput.queued")}
                </span>
            </div>
            {/* One bar an hour, oldest left, newest right: the last day's finishes across the stages. */}
            <div className="flex h-10 items-end gap-px" dir="ltr" aria-hidden>
                {hourly.map((count, index) => (
                    <div
                        key={index}
                        className="flex-1 rounded-t-sm bg-[var(--accent)]"
                        style={{ height: `${count > 0 ? Math.max((count / max) * 100, 4) : 2}%`, opacity: count > 0 ? 0.85 : 0.2 }}
                    />
                ))}
            </div>
        </section>
    );
}

// One stage's pace in a line, for its card: the day's finishes with the trend on the day before,
// then the hours its backlog takes to drain at that pace (nothing when it is not moving).
export function PaceLine({ flow, backlog }: { flow: Flow | undefined; backlog: number }) {
    const { t } = useTranslation();
    const format = useFormat();
    const pace = paceOf(flow, backlog);
    if (!pace) return null;
    const drain =
        pace.drainHours === null
            ? null
            : pace.drainHours < 48
              ? t("backoffice.pipeline.throughput.drainHours", { hours: format.number(Math.max(1, Math.round(pace.drainHours))) })
              : t("backoffice.pipeline.throughput.drainDays", { days: format.number(Math.round(pace.drainHours / DAY)) });
    return (
        <Tooltip title={t("backoffice.pipeline.throughput.hint")}>
            <span className="text-xs text-[var(--muted)]">
                {t("backoffice.pipeline.throughput.card", { day: format.number(pace.lastDay), trend: ARROWS[pace.trend] })}
                {drain && <> · {drain}</>}
            </span>
        </Tooltip>
    );
}
