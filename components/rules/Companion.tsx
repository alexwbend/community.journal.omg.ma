// A LegalRuleML companion, read: the statements grouped by the provision they interpret, each with
// its deontic modality (obligation blue, permission green, prohibition red), its bearer, its
// conditions and its consequence in words — and the document itself, wrapped, in a second tab.
// What the reading does not know is shown as its source, in place; a document that is not
// LegalRuleML at all is the source alone.
import { Alert, Collapse, Tabs, Tag, Tooltip, Typography } from "antd";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { parse, type Bearer, type Formula, type Group, type Modality, type Statement, type Term } from "./parse";
import "./rules.css";

const COLOURS: Record<Modality, string> = { Obligation: "blue", Permission: "green", Prohibition: "red" };

// An IRI by its last path segment (its fragment kept), the whole of it in a tooltip.
export function short(iri: string): string {
    const [path = iri, fragment] = iri.split("#");
    let last = path.replace(/\/+$/, "").split("/").pop() || path;
    try {
        last = decodeURIComponent(last);
    } catch {
        // keep the segment as it is
    }
    return fragment ? `${last}#${fragment}` : last;
}

function Iri(properties: { iri: string }) {
    return (
        <Tooltip title={<span className="iri rule-full">{properties.iri}</span>}>
            <span className="iri rule-iri" tabIndex={0}>
                {short(properties.iri)}
            </span>
        </Tooltip>
    );
}

function Source(properties: { xml: string }) {
    return (
        <pre dir="ltr" className="rule-source">
            {properties.xml}
        </pre>
    );
}

function TermView(properties: { term: Term }) {
    const { term } = properties;
    if (term.kind === "ind") return <Iri iri={term.iri} />;
    if (term.kind === "var") return <span className="rule-var">{term.name}</span>;
    if (term.kind === "text") return <span className="rule-text" dir="auto">{term.value}</span>;
    return <Source xml={term.xml} />;
}

function FormulaView(properties: { formula: Formula }) {
    const { t } = useTranslation();
    const { formula } = properties;
    if (formula.kind === "atom") {
        return (
            <span className="rule-atom">
                <Iri iri={formula.relation} />
                <span className="rule-punctuation">(</span>
                {formula.args.map((argument, index) => (
                    <span key={index}>
                        {index > 0 && <span className="rule-punctuation">, </span>}
                        <TermView term={argument} />
                    </span>
                ))}
                <span className="rule-punctuation">)</span>
            </span>
        );
    }
    if (formula.kind === "not")
        return (
            <span className="rule-not">
                <strong>{t("backoffice.rules.reader.not")}</strong> <FormulaView formula={formula.item} />
            </span>
        );
    if (formula.kind === "raw")
        return (
            <div className="rule-raw">
                <Typography.Text type="secondary">{t("backoffice.rules.reader.unreadable", { name: formula.name })}</Typography.Text>
                <Source xml={formula.xml} />
            </div>
        );
    return (
        <div className="rule-combined">
            <Typography.Text type="secondary">{t(formula.kind === "all" ? "backoffice.rules.reader.allOf" : "backoffice.rules.reader.anyOf")}</Typography.Text>
            <ul>
                {formula.items.map((item, index) => (
                    <li key={index}>
                        <FormulaView formula={item} />
                    </li>
                ))}
            </ul>
        </div>
    );
}

function BearerView(properties: { bearer: Bearer }) {
    const { iri, variable } = properties.bearer;
    return (
        <span className="rule-bearer">
            {iri && <Iri iri={iri} />}
            {variable && <span className="rule-var">{variable}</span>}
        </span>
    );
}

function StatementView(properties: { statement: Statement; label: (key: string) => string }) {
    const { t } = useTranslation();
    const { statement, label } = properties;
    // The statement's own modality, else the one its association applies.
    const modality = statement.modality ?? (statement.applied.find((value): value is Modality => value in COLOURS) as Modality | undefined) ?? null;
    const kind = statement.type.replace(/Statement$/, "").toLowerCase();

    return (
        <article className="rule-statement" data-modality={modality ?? undefined}>
            <header>
                {modality && <Tag color={COLOURS[modality]}>{t(`backoffice.rules.modality.${modality}`)}</Tag>}
                <Tag>{t(`backoffice.rules.reader.types.${["prescriptive", "constitutive", "penalty", "reparation", "override"].includes(kind) ? kind : "other"}`)}</Tag>
                {statement.key && <span className="iri rule-key">{statement.key}</span>}
            </header>
            {statement.caption && (
                <p dir="auto" className="rule-caption">
                    {statement.caption}
                </p>
            )}
            {statement.override && (
                <p>
                    {t("backoffice.rules.reader.overrides", { over: label(statement.override.over), under: label(statement.override.under) })}
                </p>
            )}
            {statement.reparation && (
                <p>
                    {t("backoffice.rules.reader.reparation", { penalty: statement.reparation.penalty ? label(statement.reparation.penalty) : "–", target: statement.reparation.target ? label(statement.reparation.target) : "–" })}
                </p>
            )}
            {(statement.bearers.length > 0 || statement.consequence || statement.conditions.length > 0) && (
                <dl>
                    {statement.bearers.length > 0 && (
                        <>
                            <dt>{t("backoffice.rules.reader.bearer")}</dt>
                            <dd>
                                {statement.bearers.map((bearer, index) => (
                                    <BearerView key={index} bearer={bearer} />
                                ))}
                            </dd>
                        </>
                    )}
                    {statement.conditions.length > 0 && (
                        <>
                            <dt>{t("backoffice.rules.reader.if")}</dt>
                            <dd>
                                <FormulaView formula={{ kind: "all", items: statement.conditions }} />
                            </dd>
                        </>
                    )}
                    {statement.consequence && (
                        <>
                            <dt>{t("backoffice.rules.reader.then")}</dt>
                            <dd>
                                <FormulaView formula={statement.consequence} />
                            </dd>
                        </>
                    )}
                </dl>
            )}
            {!statement.understood && !statement.override && !statement.reparation ? (
                <>
                    <Alert type="warning" showIcon message={t("backoffice.rules.reader.partial")} />
                    <Source xml={statement.xml} />
                </>
            ) : (
                <Collapse
                    ghost
                    size="small"
                    items={[{ key: "xml", label: t("backoffice.rules.reader.statementSource"), children: <Source xml={statement.xml} /> }]}
                />
            )}
        </article>
    );
}

function GroupView(properties: { group: Group; actHref: (id: string) => ReactNode; label: (key: string) => string }) {
    const { t } = useTranslation();
    const { group, actHref, label } = properties;
    const article = group.id?.match(/^art_(\d+)$/);
    return (
        <section className="rule-group" id={group.id ? `rules-${group.id}` : undefined}>
            <header>
                <h3>
                    {group.id === null
                        ? t("backoffice.rules.reader.unassigned")
                        : article
                          ? t("backoffice.rules.reader.article", { number: article[1] })
                          : <span className="iri">{group.id}</span>}
                </h3>
                <Typography.Text type="secondary">{t("backoffice.rules.reader.statements", { count: group.statements.length })}</Typography.Text>
                {group.id && <span className="rule-act-link">{actHref(group.id)}</span>}
            </header>
            <div className="rule-statements">
                {group.statements.map((statement, index) => (
                    <StatementView key={`${statement.key}-${index}`} statement={statement} label={label} />
                ))}
            </div>
        </section>
    );
}

export default function Companion(properties: { xml: string; language: string }) {
    const { t } = useTranslation();
    const { xml, language } = properties;
    const companion = useMemo(() => {
        try {
            return parse(xml);
        } catch {
            return null;
        }
    }, [xml]);

    // A statement named by its key, in the sentence that points at it.
    const label = useMemo(() => {
        const captions = new Map<string, string>();
        for (const group of companion?.groups ?? []) for (const statement of group.statements) if (statement.key) captions.set(statement.key, statement.caption ?? statement.key);
        return (key: string) => captions.get(key) ?? key;
    }, [companion]);

    const reading =
        companion === null ? (
            <Alert type="warning" showIcon message={t("backoffice.rules.reader.notReadable")} />
        ) : companion.statements === 0 ? (
            <Alert type="info" showIcon message={t("backoffice.rules.reader.empty")} />
        ) : (
            <div className="rule-groups" lang={language}>
                {companion.groups.map((group, index) => (
                    <GroupView
                        key={group.id ?? `none-${index}`}
                        group={group}
                        label={label}
                        actHref={(id) => (
                            <Link to={{ search: "?view=akn", hash: `#${id}` }}>{t("backoffice.rules.reader.inAct")}</Link>
                        )}
                    />
                ))}
            </div>
        );

    return (
        <Tabs
            defaultActiveKey={companion === null ? "source" : "reading"}
            items={[
                { key: "reading", label: t("backoffice.rules.reader.reading"), children: reading },
                { key: "source", label: t("backoffice.rules.reader.source"), children: <Source xml={xml} /> },
            ]}
        />
    );
}
