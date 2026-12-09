import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import type { Report, Stage } from "./report";

// The pipeline as an animated graph: the stages as nodes in the corpus' own flow order — the
// backlog each stage still owes (how many readings, indexes, extractions… remaining), the week's
// throughput as a sparkline, and the delivered pace as dots marching along each edge, following
// what the stage it feeds finished over the last day.
//
// The graph lays itself out from what the report tells of each stage (`core/services/stage/report.ts`,
// the table core maintains with the pipeline): a stage sits a column past the stages whose output
// it queues behind, rows spread inside a column, so a stage a PR lands places itself — no
// coordinates to keep here. Loop stages (fed through the flagged feedback) park after the flow,
// their edges drawn as dashed arcs rising into them from under the graph. Below the flow, every
// DAG step no declaration claims (`discovered`, read off core/pipeline/dags by the api) runs in a
// lane of its own DAG, laid out by the DAG's own `depends` — a DAG a PR adds draws itself here
// before anyone declares it. Drawn by hand in SVG
// (no graph library): SMIL's animateMotion carries the dots, so no JavaScript runs per frame.

// The graph's palette, matching the page's cards.
const COLORS = { active: "var(--accent)", done: "var(--valid)", stale: "var(--warn)", failed: "var(--fail)", route: "var(--line)", loop: "var(--line)", ink: "var(--ink)", muted: "var(--muted)" } as const;

// What each label means in the page's words (backoffice.pipeline.*): what each node's number is.
const LABELS = {
    issues: "backoffice.pipeline.source.issues",
    awaiting: "backoffice.pipeline.source.awaiting",
    remaining: "backoffice.pipeline.flow.remaining",
    edges: "backoffice.pipeline.refs.edges",
    decisions: "backoffice.pipeline.flow.decisions",
    rows: "backoffice.pipeline.flow.rows",
    uncounted: "backoffice.pipeline.flow.uncounted",
} as const;

const HALF_WIDTH = 55; // a node is 110 wide, 104 tall, around its centre
const HALF_HEIGHT = 52;
const COLUMN = 135; // the columns' pitch; a node's edge reaches ±55, so 25 stand between

// A node's accent colour: the state the stage is in, the story the whole page tells.
function accentOf(stage: Stage): string {
    if (stage.label === "remaining")
        return stage.failed > 0 ? COLORS.failed : stage.stale ? COLORS.stale : stage.queue + stage.awaiting > 0 ? COLORS.active : COLORS.done;
    if (stage.label === "decisions") return stage.headline > 0 ? COLORS.stale : COLORS.done;
    if (stage.label === "awaiting") return stage.headline > 0 ? COLORS.active : COLORS.done;
    // A discovered step is green once its table holds rows, grey while it has none (or no count).
    if (stage.label === "rows") return stage.headline > 0 ? COLORS.done : COLORS.loop;
    if (stage.label === "uncounted") return COLORS.loop;
    return COLORS.done;
}

// The rows a column spreads its nodes over: one on the spine, two or three on the standing
// rows, more spread evenly — the loop column stacks from the flow outwards.
const rowsOf = (count: number): number[] =>
    count === 1 ? [200] : count === 2 ? [70, 330] : count === 3 ? [70, 200, 330] : Array.from({ length: count }, (_, index) => 40 + (340 * index) / (count - 1));

const parkRowsOf = (count: number): number[] =>
    count === 1 ? [330] : count === 2 ? [330, 70] : count === 3 ? [330, 200, 70] : Array.from({ length: count }, (_, index) => 380 - (340 * index) / (count - 1));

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

    // The layout, from the declarations. Layers: a stage sits a column past the stage it queues
    // behind the most; a loop stage parks after the whole flow. Cycles would stack nothing — the
    // guard parks them with the loop column instead of recursing for ever.
    const ids = Object.keys(report.stages).filter((id) => !report.stages[id]!.discovered);
    const layers: Record<string, number> = {};
    const layerOf = (id: string): number => {
        if (id in layers) return layers[id]!;
        layers[id] = Infinity; // a dependency seen again: the cycle parks
        const stage = report.stages[id];
        layers[id] = stage && !stage.loop ? 1 + Math.max(-1, ...stage.depends.map(layerOf)) : Infinity;
        return layers[id]!;
    };
    for (const id of ids) layerOf(id);
    const flowsAt = Math.max(-1, ...ids.filter((id) => Number.isFinite(layers[id])).map((id) => layers[id]!));
    const parkAt = flowsAt + 1;
    for (const id of ids) if (!Number.isFinite(layers[id])) layers[id] = parkAt;

    const columns = new Map<number, Stage[]>();
    for (const id of ids) {
        const column = layers[id]!;
        columns.set(column, [...(columns.get(column) ?? []), report.stages[id]!]);
    }
    const placed = [...columns.entries()].flatMap(([column, members]) => {
        const rows = column === parkAt ? parkRowsOf(members.length) : rowsOf(members.length);
        return members.map((stage, index) => ({ stage, cx: 70 + COLUMN * column, cy: rows[index % rows.length]! }));
    });
    const at = (id: string) => placed.find((node) => node.stage.id === id);

    // The edges, as the declarations draw them: a straight lane between neighbours on a row, a
    // bezier across rows. Loop edges rise from a lane under the graph into the park's underside.
    const edges: { path: string; source: Stage; target: Stage; loop: boolean }[] = [];
    const loops: { path: string; target: Stage }[] = [];
    let lane = placed.reduce((max, node) => Math.max(max, node.cy + HALF_HEIGHT), 0) + 45;
    for (const node of placed) {
        for (const id of node.stage.depends) {
            const from = at(id);
            if (!from) continue; // a dependency that is not a stage's node: no edge to draw
            if (node.stage.loop) {
                // Each arc enters the park a little aside the last, the lane under them deepening.
                const entry = node.cx + (loops.filter((looped) => looped.target === node.stage).length % 3 - 1) * 25;
                loops.push({
                    path: `M ${from.cx} ${from.cy + HALF_HEIGHT} C ${from.cx} ${lane}, ${entry} ${lane}, ${entry} ${node.cy + HALF_HEIGHT}`,
                    target: node.stage,
                });
                lane += 25;
            } else {
                edges.push({
                    source: from.stage,
                    target: node.stage,
                    loop: false,
                    path:
                        from.cy === node.cy
                            ? `M ${from.cx + HALF_WIDTH} ${from.cy} L ${node.cx - HALF_WIDTH} ${node.cy}`
                            : `M ${from.cx + HALF_WIDTH} ${from.cy} C ${from.cx + HALF_WIDTH + 35} ${from.cy}, ${node.cx - HALF_WIDTH - 35} ${node.cy}, ${node.cx - HALF_WIDTH} ${node.cy}`,
                });
            }
        }
    }

    // The DAGs' own lanes, under the flow and its loop: each DAG whose steps no declaration claims,
    // its steps a column past the steps of the same lane they wait on, rows stacked when two share a
    // column (regulators' two portals). Lanes pack side by side, left to right, inside the flow's
    // own width, a new band below when the next would not fit; each lane's name stands over it.
    const LANE_HEADER = 22;
    const ROW = HALF_HEIGHT * 2 + 14;
    const LANE_GAP = 40;
    const flowWidth = 70 + COLUMN * Math.max(0, ...placed.map((node) => layers[node.stage.id]!)) + HALF_WIDTH + 15;
    const lanes: { dag: string; x: number; y: number }[] = [];
    const bands: number[] = [];
    let top = lane + 20;
    let left = 15;
    let band = 0;
    const discovered = Object.values(report.stages).filter((stage) => stage.discovered);
    for (const dag of [...new Set(discovered.map((stage) => stage.dag))]) {
        const members = discovered.filter((stage) => stage.dag === dag);
        const inLane = new Set(members.map((stage) => stage.id));
        const depth: Record<string, number> = {};
        const depthOf = (id: string): number => {
            if (id in depth) return depth[id]!;
            depth[id] = 0; // a cycle stops here
            const stage = report.stages[id]!;
            depth[id] = 1 + Math.max(-1, ...stage.depends.filter((dep) => inLane.has(dep)).map(depthOf));
            return depth[id]!;
        };
        const slots = new Map<number, number>();
        const cells = members.map((stage) => {
            const column = depthOf(stage.id);
            const row = slots.get(column) ?? 0;
            slots.set(column, row + 1);
            return { stage, column, row };
        });
        const columns = Math.max(...cells.map((cell) => cell.column)) + 1;
        const laneWidth = HALF_WIDTH * 2 + COLUMN * (columns - 1);
        const laneHeight = LANE_HEADER + ROW * Math.max(...slots.values());
        if (left > 15 && left + laneWidth > flowWidth) {
            top += band + 10;
            left = 15;
            band = 0;
        }
        if (left === 15) bands.push(top);
        for (const cell of cells) {
            placed.push({ stage: cell.stage, cx: left + HALF_WIDTH + COLUMN * cell.column, cy: top + LANE_HEADER + HALF_HEIGHT + ROW * cell.row });
            layers[cell.stage.id] = 0; // inside the flow's width by construction
        }
        lanes.push({ dag, x: left, y: top + 14 });
        left += laneWidth + LANE_GAP;
        band = Math.max(band, laneHeight);
    }
    if (lanes.length > 0) top += band;
    for (const node of placed.filter((placedNode) => placedNode.stage.discovered)) {
        for (const id of node.stage.depends) {
            const from = at(id);
            if (!from) continue;
            edges.push({
                source: from.stage,
                target: node.stage,
                loop: false,
                path:
                    from.cy === node.cy
                        ? `M ${from.cx + HALF_WIDTH} ${from.cy} L ${node.cx - HALF_WIDTH} ${node.cy}`
                        : `M ${from.cx + HALF_WIDTH} ${from.cy} C ${from.cx + HALF_WIDTH + 35} ${from.cy}, ${node.cx - HALF_WIDTH - 35} ${node.cy}, ${node.cx - HALF_WIDTH} ${node.cy}`,
            });
        }
    }

    const width = flowWidth;
    const height = (lanes.length > 0 ? top : lane) + 25;

    // A node's title: the graph's own short name for a stage (backoffice.pipeline.flow.names, where
    // the source DAG's listing and archive each stand alone instead of the card's combined word),
    // falling through to the stage's name and finally core's English, so a stage a PR lands still
    // names itself.
    const nameOf = (stage: Stage) =>
        t(`backoffice.pipeline.flow.names.${stage.id}`, {
            defaultValue: t(`backoffice.pipeline.stages.${stage.id}`, { defaultValue: stage.name }),
        });

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-4">
                <h2 className="text-base">{t("backoffice.pipeline.flow.heading")}</h2>
                <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.flow.note")}</span>
            </div>
            {/* A chart keeps its reading order whatever the page's direction; the overflow lets it
                scroll on narrow panes instead of shrinking labels into noise. */}
            <div dir="ltr" className="overflow-x-auto">
                <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("backoffice.pipeline.flow.heading")} className="block min-w-[960px] w-full h-auto">
                    {bands.map((bandTop) => (
                        <line key={bandTop} x1={10} y1={bandTop - 4} x2={width - 10} y2={bandTop - 4} stroke="var(--line)" strokeWidth={1} />
                    ))}
                    {lanes.map((laneLabel) => (
                        <text key={laneLabel.dag} x={laneLabel.x} y={laneLabel.y} fontSize={11} fill={COLORS.muted} fontFamily="ui-monospace, monospace">
                            {laneLabel.dag}
                        </text>
                    ))}
                    {loops.map((loop) => (
                        <path key={loop.path} d={loop.path} fill="none" stroke={COLORS.loop} strokeWidth={1.5} strokeDasharray="4 4" />
                    ))}
                    {edges.map((edge) => {
                        // The edge carries the receiving stage's delivered pace; a stage fed by
                        // several takes them a share each. No dots when it stood still — the
                        // march itself is the report.
                        const flow = report.flow.stages[edge.target.id];
                        const delivered = flow ? flow.lastDay / edge.target.depends.length : 0;
                        const dots = delivered > 0 ? 1 + Math.min(3, Math.floor(Math.sqrt(delivered) / 3)) : 0;
                        const duration = Math.max(1.1, Math.min(16, 16 / (1 + delivered / 12)));
                        return (
                            <g key={edge.path}>
                                <path d={edge.path} fill="none" stroke={COLORS.route} strokeWidth={2} strokeLinecap="round" />
                                {Array.from({ length: dots }, (_, dot) => (
                                    <circle key={dot} r={3} fill={COLORS.active} opacity={0.8}>
                                        <animateMotion dur={`${duration.toFixed(1)}s`} begin={`${(-(duration * dot) / dots).toFixed(1)}s`} repeatCount="indefinite" path={edge.path} />
                                    </circle>
                                ))}
                            </g>
                        );
                    })}
                    {placed.map(({ stage, cx, cy }) => {
                        const accent = accentOf(stage);
                        const hourly = report.flow.stages[stage.id]?.hourly;
                        const points = sparkline(cx, cy, hourly);
                        const sections =
                            stage.label === "remaining" && stage.total > 0
                                ? [
                                      { count: stage.done, fill: "var(--valid)" },
                                      { count: stage.queue + stage.awaiting, fill: "var(--accent)" },
                                      { count: stage.held, fill: "var(--muted)" },
                                      { count: stage.failed, fill: "var(--fail)" },
                                  ].reduce((segments, section) => {
                                      const width = (96 * section.count) / stage.total;
                                      if (width <= 0) return segments;
                                      const last = segments[segments.length - 1];
                                      return [...segments, { x: last ? last.x + last.width : cx - 48, width, fill: section.fill }];
                                  }, [] as { x: number; width: number; fill: string }[])
                                : [];
                        return (
                            <g key={stage.id}>
                                <rect x={cx - HALF_WIDTH} y={cy - HALF_HEIGHT} width={HALF_WIDTH * 2} height={HALF_HEIGHT * 2} rx={8} fill="var(--surface)" stroke="var(--line)" />
                                <rect x={cx - HALF_WIDTH} y={cy - HALF_HEIGHT} width={HALF_WIDTH * 2} height={4} rx={2} fill={accent} />
                                <text x={cx} y={cy - 36} textAnchor="middle" fontSize={11} fill={COLORS.ink}>
                                    {nameOf(stage)}
                                </text>
                                <text x={cx} y={cy - 12} textAnchor="middle" fontSize={17} fontWeight={600} fill={COLORS.ink}>
                                    {stage.label === "uncounted" ? "—" : format.number(stage.headline)}
                                </text>
                                <text x={cx} y={cy + 4} textAnchor="middle" fontSize={9} fill={COLORS.muted}>
                                    {t(LABELS[stage.label])}
                                </text>
                                <text x={cx} y={cy + 16} textAnchor="middle" fontSize={9} fill={COLORS.muted}>
                                    {hourly
                                        ? report.flow.stages[stage.id]!.lastDay > 0
                                            ? `${t("backoffice.pipeline.flow.rate", {
                                                  count: format.number(report.flow.stages[stage.id]!.lastDay),
                                              })} ${report.flow.stages[stage.id]!.lastDay > report.flow.stages[stage.id]!.previousDay ? "↑" : report.flow.stages[stage.id]!.lastDay < report.flow.stages[stage.id]!.previousDay ? "↓" : ""}`
                                            : t("backoffice.pipeline.flow.idle")
                                        : "—"}
                                </text>
                                <line x1={cx - 48} y1={cy + 44} x2={cx + 48} y2={cy + 44} stroke="var(--line)" strokeWidth={1} />
                                {points ? (
                                    <polyline points={points} fill="none" stroke={accent} strokeWidth={1.5} strokeLinejoin="round" />
                                ) : (
                                    <line x1={cx - 48} y1={cy + 44} x2={cx + 48} y2={cy + 44} stroke="var(--line)" strokeWidth={1} strokeDasharray="2 3" />
                                )}
                                {sections.map((section, index) => (
                                    <rect key={index} x={section.x} y={cy + 46} width={section.width} height={5} fill={section.fill} />
                                ))}
                                {stage.label !== "remaining" && (
                                    <text x={cx} y={cy + 49} textAnchor="middle" fontSize={9} fill={COLORS.muted}>
                                        {Object.entries(stage.extras)
                                            .map(([key, value]) => `${t(`backoffice.pipeline.flow.extras.${key}`)} ${format.number(value)}`)
                                            .join(" · ")}
                                    </text>
                                )}
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
}
