import { Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import type { Report, Throughput as Flow } from "./report";

// The pipeline's throughput at a glance: what every measured stage finished over the week the
// report carries, spread over its days (the stable rate), beside the last 24 hours (the now),
// the hour in progress, and what stands queued or sits at the providers right now. A bursty
// stage reads honestly here: a backfill one day and silence the next still average out, where a
// trailing day alone would say "2/day" about a stage that did 1,400 the day before. PaceLine
// reads one stage the same way on its card, adding the hours its backlog takes to drain at that
// average and, in the tooltip, the rate of the hours it was actually active. Pure arithmetic
// over the report, like the graph's layout: no state, no writes.

const ARROWS = { up: "↑", down: "↓", flat: "→" } as const;
const TONES = { up: "text-[var(--valid)]", down: "text-[var(--warn)]", flat: "text-[var(--muted)]" } as const;

// A stage's pace, out of its week of hourly finishes.
interface Pace {
    perDay: number; // the week spread over its days: the stable throughput
    activeHours: number; // hours of the week it finished anything
    perActiveHour: number; // the rate of those hours: what it does while it runs
    lastDay: number;
    trend: "up" | "down" | "flat";
    drainHours: number | null; // the backlog at the week's pace; null when empty or still
}

function paceOf(flow: Flow | undefined, backlog: number): Pace | null {
    if (!flow) return null;
    const week = flow.hourly.reduce((total, count) => total + count, 0);
    const activeHours = flow.hourly.filter((count) => count > 0).length;
    const perDay = week / (flow.hourly.length / 24);
    const perHour = perDay / 24;
    return {
        perDay,
        activeHours,
        perActiveHour: activeHours > 0 ? week / activeHours : 0,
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
    const days = Math.max(1, Math.round(report.flow.hours / 24));

    // The stages' weeks folded into one: a day at a time for the bars, and the sums the line tells.
    const daily = new Array<number>(days).fill(0);
    let week = 0;
    let lastDay = 0;
    let previousDay = 0;
    let lastHour = 0;
    for (const flow of flows) {
        const span = flow.hourly.length / days;
        flow.hourly.forEach((count, index) => {
            const day = Math.min(days - 1, Math.floor(index / span));
            daily[day] = (daily[day] ?? 0) + count;
        });
        week += flow.hourly.reduce((total, count) => total + count, 0);
        lastDay += flow.lastDay;
        previousDay += flow.previousDay;
        lastHour += flow.hourly[flow.hourly.length - 1] ?? 0;
    }

    const perDay = week / days;
    const trend = lastDay > previousDay ? "up" : lastDay < previousDay ? "down" : "flat";
    const change = previousDay > 0 ? Math.round(((lastDay - previousDay) / previousDay) * 100) : null;
    const inflight = stages.reduce((total, stage) => total + stage.awaiting, 0);
    const queued = stages.reduce((total, stage) => total + stage.queue, 0);
    const max = Math.max(...daily, 1);

    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-4">
                <h2 className="text-base">{t("backoffice.pipeline.throughput.heading")}</h2>
                <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.throughput.note")}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(Math.round(perDay))}</span> {t("backoffice.pipeline.throughput.average")}
                </span>
                <span>
                    <span className="font-mono text-base font-semibold">{format.number(week)}</span> {t("backoffice.pipeline.throughput.week")}
                </span>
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
            {/* One bar a day, oldest left, newest right: the week's finishes across the stages. */}
            <div className="flex h-10 items-end gap-1" dir="ltr" aria-hidden>
                {daily.map((count, index) => (
                    <div
                        key={index}
                        title={format.number(count)}
                        className="flex-1 rounded-t-sm bg-[var(--accent)]"
                        style={{ height: `${count > 0 ? Math.max((count / max) * 100, 4) : 2}%`, opacity: count > 0 ? 0.85 : 0.2 }}
                    />
                ))}
            </div>
        </section>
    );
}

// One stage's pace in a line, for its card: the week's average a day and the last 24 hours
// against the day before, then the hours its backlog takes to drain at that average. The
// tooltip carries what the line cannot: how many hours of the week it was active, and at what
// rate while it was.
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
              : t("backoffice.pipeline.throughput.drainDays", { days: format.number(Math.round(pace.drainHours / 24)) });
    const hint =
        pace.activeHours > 0
            ? `${t("backoffice.pipeline.throughput.hint")} · ${t("backoffice.pipeline.throughput.active", {
                  rate: format.number(Math.round(pace.perActiveHour)),
                  hours: format.number(pace.activeHours),
              })}`
            : t("backoffice.pipeline.throughput.hint");
    return (
        <Tooltip title={hint}>
            <span className="text-xs text-[var(--muted)]">
                {t("backoffice.pipeline.throughput.card", {
                    day: format.number(Math.round(pace.perDay)),
                    last: format.number(pace.lastDay),
                    trend: ARROWS[pace.trend],
                })}
                {drain && <> · {drain}</>}
            </span>
        </Tooltip>
    );
}
