import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import type { Report, Stage, Throughput } from "./report";

// The pipeline as an animated graph: the stages as nodes in the corpus' own flow order — the
// backlog each stage still owes as its number (how many readings, indexes, extractions…
// remaining), the week's throughput as a sparkline, and the delivered pace as dots marching
// along each edge, following what the stage it feeds finished over the last day. Drawn by hand
// in SVG (no graph library): the pipeline is one fixed small DAG — source, the enrichment
// stages, the passes that sweep what they left — so the layout is written once here as
// coordinates, in reading order: three rows (the reading branch over, the citations branch
// under) and a lane at the bottom for the review loop's three dashed paths — the flag-raising
// stages (index, location, texts) feed the review stage, where a person's decisions on core's
// flags are applied. The pacing comes from the report itself (`flow`, derived from core's own
// timestamps), and the page's refresh re-renders it; SMIL's animateMotion carries the dots, so
// no JavaScript runs per frame.

// The graph's palette, matching the page's cards: emerald for a stage done, sky for one with a
// queue standing at work, amber for one stalled, red for one that owes a look at failures.
const COLORS = { active: "#0284c7", done: "#059669", stale: "#d97706", failed: "#dc2626", route: "#e7e5e4", loop: "#d6d3d1", ink: "#404040", muted: "#8c8c8c" } as const;

// Node centres: columns 135 apart, three rows; the node a stage owns is 110 × 104 around it.
const NODES = {
    listing: [70, 200],
    archive: [205, 200],
    inspection: [340, 200],
    reading: [475, 70],
    index: [475, 330],
    location: [610, 200],
    texts: [745, 200],
    akn: [880, 200],
    refs: [1015, 70],
    rules: [1015, 330],
    review: [1150, 330],
} as const;
type NodeId = keyof typeof NODES;

// The corpus' flow: each edge carries the pace of the stage that receives it (price of a shared
// intake — location is fed by reading and index both — halved over its two edges).
const EDGES: { to: NodeId; path: string; share?: number }[] = [
    { to: "archive", path: "M 125 200 L 150 200" },
    { to: "inspection", path: "M 260 200 L 285 200" },
    { to: "reading", path: "M 395 200 C 430 200, 385 70, 420 70" },
    { to: "index", path: "M 395 200 C 430 200, 385 330, 420 330" },
    { to: "location", path: "M 530 70 C 565 70, 520 200, 555 200", share: 2 },
    { to: "location", path: "M 530 330 C 565 330, 520 200, 555 200", share: 2 },
    { to: "texts", path: "M 665 200 L 690 200" },
    { to: "akn", path: "M 800 200 L 825 200" },
    { to: "refs", path: "M 935 200 C 970 200, 925 70, 960 70" },
    { to: "rules", path: "M 935 200 C 970 200, 925 330, 960 330" },
];

// The review loop's three dashed paths — from each flag-raising stage's underside, along the
// lane beneath the graph, rising into the review node's underside. Dots never march here: an
// applied decision deletes itself (services/flags), so the review stage leaves no throughput
// behind — its backlog is its story.
const LOOPS = [
    "M 475 382 C 475 476, 1125 476, 1125 382",
    "M 610 252 C 610 480, 1150 480, 1150 382",
    "M 745 252 C 745 500, 1175 500, 1175 382",
];

// The week of finished work as a sparkline's points: 96 wide, 20 tall, newest at the right.
function sparkline(cx: number, cy: number, hourly: number[] | undefined): string | null {
    if (!hourly) return null;
    const max = Math.max(...hourly, 1);
    return hourly
        .map((count, at) => `${(cx - 48 + (96 * at) / hourly.length).toFixed(1)},${(cy + 44 - (20 * count) / max).toFixed(1)}`)
        .join(" ");
}

export default function Flow({ report }: { report: Report }) {
    const { t } = useTranslation();
    const format = useFormat();

    // What each node says: its number and its label, its stage row when it has one (the bar and
    // the backlog bucket), and its accent colour. The source, refs and review nodes stand outside
    // the stages table, with numbers of their own.
    const node = (id: NodeId): { title: string; count: number; label: string; stage?: Stage; flow?: Throughput; accent: string } => {
        const stage = (report.stages as Partial<Record<NodeId, Stage>>)[id];
        const flow = (report.flow.stages as Partial<Record<NodeId, Throughput>>)[id];
        const backlog = stage ? stage.queue + stage.awaiting : 0;
        const accent = stage
            ? stage.failed > 0
                ? COLORS.failed
                : stage.stale
                  ? COLORS.stale
                  : backlog > 0
                    ? COLORS.active
                    : COLORS.done
            : id === "listing"
              ? report.source.stale || report.source.changed > 0
                  ? COLORS.stale
                  : COLORS.done
              : id === "archive"
                ? report.source.awaiting > 0
                  ? COLORS.active
                  : COLORS.done
                : id === "review"
                  ? report.review.queue > 0
                    ? COLORS.stale
                    : COLORS.done
                  : COLORS.done;
        switch (id) {
            case "listing":
                return { title: t("backoffice.pipeline.flow.names.listing"), count: report.source.issues, label: t("backoffice.pipeline.source.issues"), flow, accent };
            case "archive":
                return { title: t("backoffice.pipeline.flow.names.archive"), count: report.source.awaiting, label: t("backoffice.pipeline.source.awaiting"), accent };
            case "refs":
                return { title: t("backoffice.pipeline.stages.refs"), count: report.refs.edges, label: t("backoffice.pipeline.refs.edges"), flow, accent };
            case "review":
                return { title: t("backoffice.pipeline.stages.review"), count: report.review.queue, label: t("backoffice.pipeline.flow.decisions"), accent };
            default:
                return {
                    title: t(`backoffice.pipeline.stages.${id}`),
                    count: backlog,
                    label: t("backoffice.pipeline.flow.remaining"),
                    stage,
                    flow,
                    accent,
                };
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-4">
                <h2 className="text-base">{t("backoffice.pipeline.flow.heading")}</h2>
                <span className="text-xs text-neutral-500">{t("backoffice.pipeline.flow.note")}</span>
            </div>
            {/* A chart keeps its reading order whatever the page's direction; the overflow lets it
                scroll on narrow panes instead of shrinking labels into noise. */}
            <div dir="ltr" className="overflow-x-auto">
                <svg viewBox="0 0 1220 500" role="img" aria-label={t("backoffice.pipeline.flow.heading")} className="block min-w-[960px] w-full h-auto">
                    {LOOPS.map((path) => (
                        <path key={path} d={path} fill="none" stroke={COLORS.loop} strokeWidth={1.5} strokeDasharray="4 4" />
                    ))}
                    {EDGES.map(({ to, path, share }) => {
                        // The edge carries the receiving stage's delivered pace: no dots when it stood
                        // still, more — and faster — the more it finished.
                        const delivered = ((report.flow.stages as Partial<Record<NodeId, Throughput>>)[to]?.lastDay ?? 0) / (share ?? 1);
                        const dots = delivered > 0 ? 1 + Math.min(3, Math.floor(Math.sqrt(delivered) / 3)) : 0;
                        const duration = Math.max(1.1, Math.min(16, 16 / (1 + delivered / 12)));
                        return (
                            <g key={path}>
                                <path d={path} fill="none" stroke={COLORS.route} strokeWidth={2} strokeLinecap="round" />
                                {Array.from({ length: dots }, (_, dot) => (
                                    <circle key={dot} r={3} fill={COLORS.active} opacity={0.8}>
                                        <animateMotion dur={`${duration.toFixed(1)}s`} begin={`${(-(duration * dot) / dots).toFixed(1)}s`} repeatCount="indefinite" path={path} />
                                    </circle>
                                ))}
                            </g>
                        );
                    })}
                    {(Object.keys(NODES) as NodeId[]).map((id) => {
                        const [cx, cy] = NODES[id];
                        const { title, count, label, stage, flow, accent } = node(id);
                        const points = sparkline(cx, cy, flow?.hourly);
                        const bar =
                            stage && stage.total > 0
                                ? [
                                      { count: stage.done, fill: "#10b981" },
                                      { count: stage.queue + stage.awaiting, fill: "#38bdf8" },
                                      { count: stage.held, fill: "#d6d3d1" },
                                      { count: stage.failed, fill: "#ef4444" },
                                  ].reduce((segments, section) => {
                                      const width = (96 * section.count) / stage.total;
                                      if (width <= 0) return segments;
                                      const last = segments[segments.length - 1];
                                      return [...segments, { x: last ? last.x + last.width : cx - 48, width, fill: section.fill }];
                                  }, [] as { x: number; width: number; fill: string }[])
                                : [];
                        return (
                            <g key={id}>
                                <rect x={cx - 55} y={cy - 52} width={110} height={104} rx={8} fill="#ffffff" stroke="#e5e5e5" />
                                <rect x={cx - 55} y={cy - 52} width={110} height={4} rx={2} fill={accent} />
                                <text x={cx} y={cy - 36} textAnchor="middle" fontSize={11} fill={COLORS.ink}>
                                    {title}
                                </text>
                                <text x={cx} y={cy - 12} textAnchor="middle" fontSize={17} fontWeight={600} fill={COLORS.ink}>
                                    {format.number(count)}
                                </text>
                                <text x={cx} y={cy + 4} textAnchor="middle" fontSize={9} fill={COLORS.muted} fontFamily="inherit">
                                    {label}
                                </text>
                                <text x={cx} y={cy + 16} textAnchor="middle" fontSize={9} fill={COLORS.muted}>
                                    {flow
                                        ? flow.lastDay > 0
                                            ? `${t("backoffice.pipeline.flow.rate", { count: format.number(flow.lastDay) })} ${flow.lastDay > flow.previousDay ? "↑" : flow.lastDay < flow.previousDay ? "↓" : ""}`
                                            : t("backoffice.pipeline.flow.idle")
                                        : "—"}
                                </text>
                                <line x1={cx - 48} y1={cy + 44} x2={cx + 48} y2={cy + 44} stroke="#f0f0f0" strokeWidth={1} />
                                {points ? (
                                    <polyline points={points} fill="none" stroke={accent} strokeWidth={1.5} strokeLinejoin="round" />
                                ) : (
                                    <line x1={cx - 48} y1={cy + 44} x2={cx + 48} y2={cy + 44} stroke="#e5e5e5" strokeWidth={1} strokeDasharray="2 3" />
                                )}
                                {bar.map((section, at) => (
                                    <rect key={at} x={section.x} y={cy + 46} width={section.width} height={5} fill={section.fill} />
                                ))}
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
}
