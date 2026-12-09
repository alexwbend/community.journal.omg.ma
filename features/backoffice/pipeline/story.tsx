import { Tooltip } from "antd";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import type { Artifact, Report, Stage } from "./report";

// The report in prose: the corpus told artifact by artifact, in the pipeline's own order — the
// Bulletin officiel issues, their pages, the indexes, the located texts, the documents, the Akoma
// Ntoso acts, the LegalRuleML companions, the citations and the flags — each paragraph saying what
// the artifact is, how much of it exists and how much is still owed, with where it lives and which
// stages make it underneath. The artifacts are core's declarations (core/services/stage/report.ts,
// ARTIFACTS); the source DAGs that feed nothing downstream yet follow as "other sources", straight
// from the DAGs. The stage cards and the graph below stay the machine view; this is the reading one.

type State = "failed" | "stale" | "active" | "done";

const DOTS: Record<State, string> = { failed: "bg-[var(--fail)]", stale: "bg-[var(--warn)]", active: "bg-[var(--accent)]", done: "bg-[var(--valid)]" };

// The state of the stages an artifact comes out of, worst first: what the dot beside it says.
function stateOf(stages: Stage[]): State {
    if (stages.some((stage) => stage.failed > 0)) return "failed";
    if (stages.some((stage) => stage.stale)) return "stale";
    if (stages.some((stage) => stage.queue + stage.awaiting > 0)) return "active";
    return "done";
}

export default function Story({ report }: { report: Report }) {
    const { t } = useTranslation();
    const format = useFormat();

    // A stage by the graph's own short name first (listing and archive each alone, not the card's
    // combined "listing · archive"), then the card's, then core's English.
    const nameOf = (id: string) =>
        t(`backoffice.pipeline.flow.names.${id}`, {
            defaultValue: t(`backoffice.pipeline.stages.${id}`, { defaultValue: report.stages[id]?.name ?? id }),
        });

    // A story's {figure} slots filled from its figures, each number bold so the paragraph reads at a
    // glance; a slot with no figure says so rather than vanishing.
    const fill = (template: string, figures: Record<string, number>): ReactNode[] =>
        template.split(/\{(\w+)\}/).map((part, index) =>
            index % 2 === 1 ? (
                <strong key={index} className="font-mono font-semibold">
                    {part in figures ? format.number(figures[part]!) : "?"}
                </strong>
            ) : (
                part
            ),
        );

    const paragraph = (artifact: Artifact, position: number) => {
        const stages = artifact.madeBy.map((id) => report.stages[id]).filter((stage): stage is Stage => Boolean(stage));
        const state = stateOf(stages);
        return (
            <li key={artifact.id} className="flex gap-3">
                <Tooltip title={t(`backoffice.pipeline.story.states.${state}`)}>
                    <span className={`mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full ${DOTS[state]}`} />
                </Tooltip>
                <div className="flex flex-col gap-0.5">
                    <span className="font-medium">
                        {position}. {t(`backoffice.pipeline.artifacts.${artifact.id}.name`, { defaultValue: artifact.name })}
                    </span>
                    <p className="m-0 text-sm leading-relaxed">
                        {fill(t(`backoffice.pipeline.artifacts.${artifact.id}.story`, { defaultValue: artifact.story }), artifact.figures)}
                    </p>
                    <span className="text-xs text-[var(--muted)]">
                        <span dir="ltr" className="font-mono">
                            {artifact.where}
                        </span>{" "}
                        · {t("backoffice.pipeline.story.madeBy", { stages: artifact.madeBy.map(nameOf).join(", ") })}
                    </span>
                </div>
            </li>
        );
    };

    // The DAGs whose steps no declaration claims — the sources feeding nothing downstream yet — told
    // from what the DAG itself says: its description's first sentence, then each step and its count.
    const discovered = Object.values(report.stages).filter((stage) => stage.discovered);
    const others = report.pipelines
        .map((pipeline) => ({ pipeline, steps: pipeline.steps.filter((step) => discovered.some((stage) => stage.id === `${pipeline.id}/${step.id}`)) }))
        .filter((other) => other.steps.length > 0);
    const firstSentence = (text: string | null) => (text ? (text.replace(/\s+/g, " ").trim().match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim() : "");

    return (
        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline gap-4">
                <h2 className="text-base">{t("backoffice.pipeline.story.heading")}</h2>
                <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.story.note")}</span>
            </div>
            <ol className="m-0 flex list-none flex-col gap-4 p-0">{report.artifacts.map((artifact, index) => paragraph(artifact, index + 1))}</ol>
            {others.length > 0 && (
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-baseline gap-4">
                        <h3 className="text-sm font-medium">{t("backoffice.pipeline.story.others")}</h3>
                        <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.story.othersNote")}</span>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {others.map(({ pipeline, steps }) => (
                            <li key={pipeline.id} className="flex flex-col gap-0.5 text-sm">
                                <span>
                                    <span dir="ltr" className="font-mono font-medium">
                                        {pipeline.id}
                                    </span>{" "}
                                    — <span dir="ltr">{firstSentence(pipeline.description)}</span>
                                </span>
                                <span className="text-xs text-[var(--muted)]" dir="ltr">
                                    {steps
                                        .map((step) =>
                                            step.count === null
                                                ? t("backoffice.pipeline.story.stepUncounted", { step: step.id })
                                                : t("backoffice.pipeline.story.step", {
                                                      step: step.id,
                                                      count: format.number(step.count),
                                                      when: step.last ? format.moment(step.last) : t("backoffice.pipeline.never"),
                                                  }),
                                        )
                                        .join(" · ")}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </section>
    );
}
