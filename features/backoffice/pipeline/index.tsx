import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Space, Spin, Table, Tag, Tooltip, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { API } from "../../../services/api";
import Center from "../../../components/Center";
import { useFormat } from "../../../services/i18n/format";
import { textPath } from "../texts";
import Flow from "./flow";
import Story from "./story";
import Throughput, { PaceLine } from "./throughput";
import type { Report, Stage } from "./report";
import PageHeader from "../../../components/PageHeader";

// The pipeline's report (/pipeline, resources/pipeline.ts): the corpus read back as core's stages
// leave it — one card a stage, stacked flow bars of what is done, queued, held and failed — the
// answer to "did it progress, where is it blocked, what needs our eye" without opening Dagu.
// Dagu stays the machine room (the header button); this page is the walk past the machine floor:
// the verdict in one line, the throughput at a glance, the stages in the pipeline's own order,
// the failures as a worklist that links straight to the issue or text each one is about.
//
// Every number is one read of the corpus database, so the page refreshes itself (30 s) and the
// verdicts read: a stage that finished nothing with a queue standing is stalled — the heart rate
// the corpus itself records, one `last` stamp per stage.

// Where a failure's subject is reviewed: an issue in the gazette, a text on its own page.
// "ar/7554-bis" is an issue; "ar/7185#3" a text — the key core's enrichers log, position first.
function subjectPath(subject: string): string {
    const hash = subject.indexOf("#");
    const issue = hash === -1 ? subject : subject.slice(0, hash);
    const position = hash === -1 ? "" : subject.slice(hash + 1);
    const slash = issue.indexOf("/");
    const language = issue.slice(0, slash);
    const number = issue.slice(slash + 1);
    return language && number
        ? position
            ? textPath(language, number, Number(position))
            : `/backoffice/gazette/${language}/${encodeURIComponent(number)}`
        : "/backoffice/gazette";
}

// What the bar is made of, in one place: the colour, the label, the bucket.
const SECTIONS = [
    { bucket: "done" as const, dot: "bg-[var(--valid)]", bar: "bg-[var(--valid)]", key: "done" },
    { bucket: "queue" as const, dot: "bg-[var(--accent)]", bar: "bg-[var(--accent)]", key: "queued" },
    { bucket: "held" as const, dot: "bg-[var(--muted)]", bar: "bg-[var(--muted)]", key: "held" },
    { bucket: "failed" as const, dot: "bg-[var(--fail)]", bar: "bg-[var(--fail)]", key: "failed" },
];

export default function Pipeline() {
    const { t } = useTranslation();
    const format = useFormat();
    const query = useQuery({
        queryKey: ["pipeline", "report"],
        queryFn: async (): Promise<Report> => {
            const response = await fetch(new URL("/pipeline", API));
            if (!response.ok) throw new Error(`Failed to load the pipeline report: ${response.status}`);
            return response.json();
        },
        refetchInterval: 30_000,
    });

    if (query.isPending) {
        return (
            <Center>
                <Spin />
            </Center>
        );
    }

    if (query.isError) {
        return <Alert type="error" showIcon message={t("backoffice.pipeline.heading")} description={(query.error as Error).message} />;
    }

    const report = query.data!;

    // The stages exactly as core declares them (core/services/stage/report.ts, in flow order), read
    // by their own words — a stage a PR lands is whole here without this file changing. The
    // enrichers (label "remaining") carry the stacked-bar cards; the acquisition DAG is the source
    // card below (report.source, listing and archive together); the sweeps the flow leaves —
    // citations (edges) and review (decisions) — each keep their own one-line card.
    const stages = Object.values(report.stages);
    const enrichers = stages.filter((stage) => stage.label === "remaining");
    const refs = stages.find((stage) => stage.label === "edges") ?? null;
    const review = stages.find((stage) => stage.label === "decisions") ?? null;

    // A stage's name and the subject it owns, in the page's words with core's English as the
    // fallback a new stage leans on until the locales catch up.
    const nameOf = (stage: Stage) => t(`backoffice.pipeline.stages.${stage.id}`, { defaultValue: stage.name });
    // A paid stage by the batch purpose its failed items carry (akn → conversion, rules → companions).
    const purposeName = (purpose: string) => {
        const stage = stages.find((candidate) => candidate.batchPurpose === purpose);
        return stage ? nameOf(stage) : purpose;
    };

    // The verdict, from the report's own signals: a provider that stopped billing blocks its paid
    // stages outright (a ModelPause stands until a probe gets through); a stage whose queue stands
    // with no finished work inside its window has stopped moving; anything failed is a piece of
    // work — rows, batches, flagged listing changes — waiting for a person; and otherwise it is
    // either working through its queues or standing idle with everything drained.
    const paused = report.pauses.length > 0;
    const stalled = stages.filter((stage) => stage.stale).map(nameOf);
    const toLook =
        stages.reduce((sum, stage) => sum + stage.failures.length, 0) +
        (report.source.changed > 0 ? 1 : 0) +
        report.batches.stuck.length +
        report.batches.failed.length;
    const kind = paused || stalled.length > 0 || report.source.stale ? "blocked" : toLook > 0 ? "attention" : stages.some((stage) => stage.queue > 0) ? "running" : "drained";

    // The failures as one worklist, worst first: each stage's failed rows by message, the listing
    // changes flagged for review, and the providers' failed or stuck batches. Links walk straight
    // to the subject being talked about.
    const failures = [
        ...stages.flatMap((stage) => stage.failures.map((failure) => ({ stage: nameOf(stage), ...failure }))),
        ...(report.source.changed > 0
            ? [{ stage: t("backoffice.pipeline.stages.listing"), count: report.source.changed, message: t("backoffice.pipeline.changed"), subjects: report.source.examples }]
            : []),
        ...report.batches.stuck.map((batch) => ({
            stage: purposeName(batch.purpose),
            count: batch.items,
            message: t("backoffice.pipeline.stuckBatch", { id: batch.id }),
            subjects: [],
        })),
        ...report.batches.failed.map((batch) => ({
            stage: purposeName(batch.purpose),
            count: batch.items,
            message: batch.error ? `${t("backoffice.pipeline.failedBatch", { id: batch.id })}: ${batch.error}` : t("backoffice.pipeline.failedBatch", { id: batch.id }),
            subjects: [],
        })),
    ];

    // The blocks spelled out in the banner: each pause and each stalled stage by name.
    const blockers = report.pauses.map((pause) => ({
        key: pause.provider,
        line: t("backoffice.pipeline.paused", { provider: pause.provider, reason: pause.reason, when: format.moment(pause.since) }),
    }));
    if (stalled.length > 0) blockers.push({ key: "stalled", line: t("backoffice.pipeline.blocked", { stages: stalled.join(", ") }) });
    if (report.source.stale) blockers.push({ key: "source", line: t("backoffice.pipeline.sourceStale") });

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.pipeline.heading")}
                description={t("backoffice.pipeline.note")}
                actions={
                    <>
                        <Space>
                            <Button onClick={() => query.refetch()} loading={query.isFetching}>
                                {t("backoffice.pipeline.refresh")}
                            </Button>
                            <Button href={`${API}/backoffice/pipeline`} target="_blank">
                                {t("backoffice.pipeline.orchestrator")}
                            </Button>
                        </Space>
                    </>
                }
            />

            <Alert
                type={kind === "blocked" ? "error" : kind === "attention" ? "warning" : kind === "running" ? "info" : "success"}
                showIcon
                message={<span className="text-base">{t(`backoffice.pipeline.verdict.${kind}`)}</span>}
                description={
                    <div className="flex flex-col gap-1">
                        {kind === "attention" && t("backoffice.pipeline.attention", { count: toLook })}
                        {kind === "running" &&
                            t("backoffice.pipeline.running", {
                                queued: format.number(stages.reduce((sum, stage) => sum + stage.queue + stage.awaiting, 0)),
                            })}
                        {kind === "drained" && t("backoffice.pipeline.drained")}
                        {blockers.map((blocker) => (
                            <span key={blocker.key}>{blocker.line}</span>
                        ))}
                        <span className="text-[var(--muted)]">{t("backoffice.pipeline.asOf", { when: format.moment(report.at) })}</span>
                    </div>
                }
            />

            {/* The volume first: what the stages finished over the last day and the hour, against
                the day before, and what stands queued or in flight right now. */}
            <Throughput report={report} />

            {/* The corpus in prose: artifact by artifact, what exists and what is owed — the
                reading view; the graph and the cards below are the machine view of the same. */}
            <Story report={report} />

            {/* The big picture first: the whole pipeline as an animated graph — each stage's
                backlog and the week's throughput, the dots on the edges marching at the pace the
                stages delivered over the last day. */}
            <Flow report={report} />

            {/* The pipeline's floor: the acquisition DAG's card, then the enrichment stages in the
                corpus' own flow order, then the two passes that sweep what the enrichment left. */}
            <div className="flex flex-wrap gap-3">
                <Card
                    size="small"
                    title={<span>{t("backoffice.pipeline.stages.listing")}</span>}
                    className="min-w-60 grow basis-72"
                    extra={report.source.stale ? <Tag color="error">{t("backoffice.pipeline.stale")}</Tag> : undefined}
                >
                    <div className="flex flex-col gap-1 text-sm">
                        <span>
                            <span className="font-mono">{format.number(report.source.issues)}</span> {t("backoffice.pipeline.source.issues")}
                        </span>
                        <span>
                            <span className={`font-mono ${report.source.changed > 0 ? "text-[var(--fail)]" : ""}`}>{format.number(report.source.changed)}</span>{" "}
                            {t("backoffice.pipeline.source.changed")}
                        </span>
                        <span>
                            <span className="font-mono">{format.number(report.source.awaiting)}</span> {t("backoffice.pipeline.source.awaiting")}
                        </span>
                        <Typography.Text type="secondary" className="text-xs">
                            {t("backoffice.pipeline.source.last", { when: report.source.last ? format.moment(report.source.last) : t("backoffice.pipeline.never") })}
                        </Typography.Text>
                    </div>
                </Card>

                {enrichers.map((stage) => {
                    const sections = SECTIONS.map((section) => ({ ...section, count: stage[section.bucket] }));
                    return (
                        <Card
                            key={stage.id}
                            size="small"
                            title={
                                <Tooltip title={t(`backoffice.pipeline.descriptions.${stage.id}`, { defaultValue: stage.describe ?? "" })}>
                                    <span>{nameOf(stage)}</span>
                                </Tooltip>
                            }
                            className="min-w-60 grow basis-72"
                            extra={
                                stage.failed > 0 ? (
                                    <Tag color="error">
                                        {t("backoffice.pipeline.counts.failed")} {format.number(stage.failed)}
                                    </Tag>
                                ) : stage.stale ? (
                                    <Tag color="warning">{t("backoffice.pipeline.stale")}</Tag>
                                ) : stage.queue === 0 ? (
                                    <Tag color="success">{t("backoffice.pipeline.drainedTag")}</Tag>
                                ) : undefined
                            }
                        >
                            <div className="flex flex-col gap-2">
                                <Tooltip
                                    title={sections
                                        .filter((section) => section.count > 0)
                                        .map((section) => `${t(`backoffice.pipeline.counts.${section.key}`)}: ${format.number(section.count)}`)
                                        .join(" · ")}
                                >
                                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
                                        {sections.map((section) => (
                                            <div key={section.key} className={section.bar} style={{ width: `${(section.count / Math.max(stage.total, 1)) * 100}%` }} />
                                        ))}
                                    </div>
                                </Tooltip>
                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                                    {sections.map((section) => (
                                        <span key={section.key} className="flex items-center gap-1">
                                            <span className={`inline-block h-2 w-2 rounded-full ${section.dot}`} />
                                            <span className="font-mono">{format.number(section.count)}</span> {t(`backoffice.pipeline.counts.${section.key}`)}
                                        </span>
                                    ))}
                                    {stage.awaiting > 0 && (
                                        <span className="text-[var(--accent)]">
                                            {t("backoffice.pipeline.awaiting", { count: format.number(stage.awaiting) })}
                                        </span>
                                    )}
                                </div>
                                <Typography.Text type="secondary" className="text-xs">
                                    {t("backoffice.pipeline.last", { when: stage.last ? format.moment(stage.last) : t("backoffice.pipeline.never") })}
                                </Typography.Text>
                                <PaceLine flow={report.flow.stages[stage.id]} backlog={stage.queue + stage.awaiting} />
                            </div>
                        </Card>
                    );
                })}

                {refs && (
                    <Card size="small" title={nameOf(refs)} className="min-w-60 grow basis-72">
                        <div className="flex flex-col gap-1 text-sm">
                            <span>
                                <span className="font-mono">{format.number(refs.headline)}</span> {t("backoffice.pipeline.refs.edges")},{" "}
                                <span className="font-mono">{format.number(refs.extras.resolved ?? 0)}</span> {t("backoffice.pipeline.refs.resolved")}
                            </span>
                            <Typography.Text type="secondary" className="text-xs">
                                {t("backoffice.pipeline.last", { when: refs.last ? format.moment(refs.last) : t("backoffice.pipeline.never") })}
                            </Typography.Text>
                            <PaceLine flow={report.flow.stages[refs.id]} backlog={0} />
                        </div>
                    </Card>
                )}

                {review && (
                    <Card size="small" title={nameOf(review)} className="min-w-60 grow basis-72">
                        <div className="flex flex-col gap-1 text-sm">
                            <span>
                                <Link to="/backoffice/flags" className="font-mono">
                                    {format.number(review.headline)}
                                </Link>{" "}
                                {t("backoffice.pipeline.review.queue")}
                            </span>
                        </div>
                    </Card>
                )}
            </div>

            {/* The worklist: every failure the corpus records, grouped as rows, each subject a
                link to the place it is dealt with. */}
            <div className="flex flex-col gap-2">
                <div className="flex items-center gap-4">
                    <h2 className="text-base">{t("backoffice.pipeline.errors.heading")}</h2>
                    {failures.length === 0 && (
                        <Typography.Text type="secondary">{t("backoffice.pipeline.errors.none")}</Typography.Text>
                    )}
                </div>
                {failures.length > 0 && (
                    <Table
                        rowKey={(row) => `${row.stage}:${row.message}:${row.count}`}
                        size="small"
                        pagination={false}
                        dataSource={failures}
                        columns={[
                            { title: t("backoffice.pipeline.errors.stage"), dataIndex: "stage", width: 140 },
                            { title: t("backoffice.pipeline.errors.count"), dataIndex: "count", width: 90, render: (count: number) => <span className="font-mono">{format.number(count)}</span> },
                            {
                                title: t("backoffice.pipeline.errors.message"),
                                dataIndex: "message",
                                render: (message: string | null) => <span dir="auto" className="text-xs">{message ?? "–"}</span>,
                            },
                            {
                                title: t("backoffice.pipeline.errors.where"),
                                dataIndex: "subjects",
                                render: (subjects: string[]) => (
                                    <span className="flex flex-wrap gap-x-3" dir="ltr">
                                        {subjects.map((subject) => (
                                            <Link key={subject} to={subjectPath(subject)} className="font-mono text-xs">
                                                {subject}
                                            </Link>
                                        ))}
                                    </span>
                                ),
                            },
                        ]}
                    />
                )}
            </div>

            {/* Every pipeline, discovered from the DAGs (core/pipeline/dags, parsed by the report):
                each DAG and its steps, the count and last run where the report can read them. A DAG
                the team adds — or a step added to one — appears here on its own, so the overview
                tracks the orchestrator's definition without this page changing. */}
            <div className="flex flex-col gap-2">
                <div className="flex items-baseline gap-4">
                    <h2 className="text-base">{t("backoffice.pipeline.pipelines.heading")}</h2>
                    <span className="text-xs text-[var(--muted)]">{t("backoffice.pipeline.pipelines.note")}</span>
                </div>
                <div className="flex flex-wrap gap-3">
                    {report.pipelines.map((pipeline) => (
                        <Card
                            key={pipeline.id}
                            size="small"
                            title={
                                <Tooltip title={pipeline.description ?? ""}>
                                    <span className="font-mono text-sm" dir="ltr">
                                        {pipeline.id}
                                    </span>
                                </Tooltip>
                            }
                            extra={
                                <Tag className="me-0 font-mono text-xs" color={pipeline.schedule ? "default" : "blue"}>
                                    {pipeline.schedule ?? t("backoffice.pipeline.pipelines.manual")}
                                </Tag>
                            }
                            className="min-w-72 grow basis-96"
                        >
                            <div className="flex flex-col gap-1 text-sm" dir="ltr">
                                {pipeline.steps.map((step) => (
                                    <div key={step.id} className="flex items-baseline justify-between gap-3">
                                        <Tooltip title={step.description ?? ""}>
                                            <span className="font-mono text-xs">{step.id}</span>
                                        </Tooltip>
                                        <span className="flex items-baseline gap-2 whitespace-nowrap text-xs text-[var(--muted)]">
                                            {step.count !== null && <span className="font-mono">{format.number(step.count)}</span>}
                                            {step.last && <span>{format.moment(step.last)}</span>}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            {/* The corpus' ledgers, compact: the flags awaiting review (the flag queue's own
                filters, one link per severity), what is in flight at the providers, and what the
                paid calls have cost. */}
            <div className="flex flex-wrap gap-3">
                <Card size="small" title={t("backoffice.pipeline.flags.heading")} className="min-w-60 grow basis-72">
                    <Space wrap>
                        {["serious", "warning", "note"].map((severity) => (
                            <Link key={severity} to={`/backoffice/flags?severity=${severity}&state=open`}>
                                <Tag color={severity === "serious" ? "error" : severity === "warning" ? "warning" : "default"} className="me-0">
                                    {t(`backoffice.flags.severities.${severity}`)} {format.number(report.flags[severity] ?? 0)}
                                </Tag>
                            </Link>
                        ))}
                    </Space>
                </Card>
                <Card size="small" title={t("backoffice.pipeline.batches.heading")} className="min-w-60 grow basis-72">
                    <span className="text-sm">
                        <span className="font-mono">{format.number(report.batches.waiting)}</span> {t("backoffice.pipeline.batches.waiting")}
                        {report.batches.skipped > 0 && (
                            <span>
                                {" "}
                                · <span className="font-mono">{format.number(report.batches.skipped)}</span> {t("backoffice.pipeline.batches.skipped")}
                            </span>
                        )}
                    </span>
                </Card>
                <Card size="small" title={t("backoffice.pipeline.models.heading")} className="min-w-60 grow basis-72">
                    <span className="text-sm">
                        <span className="font-mono">{format.number(report.models.calls)}</span> {t("backoffice.pipeline.models.calls")} ·{" "}
                        <span className="font-mono">${format.number(report.models.spentUsd)}</span>
                    </span>
                </Card>
            </div>
        </div>
    );
}
