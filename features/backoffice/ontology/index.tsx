// The vocabulary itself, browsed: EuroVoc's 7,652 concepts with their labels, definitions,
// lineage, and — what makes the corpus side real — each concept's link to the acts that carry it,
// parsed from the acts' own references (/ontology/eurovoc/corpus). Until the annotation pass
// writes its references, that link is honestly zero everywhere and the coverage line says so;
// as the pass drains, this screen fills until it is the corpus' concept dashboard.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Empty, Input, Space, Table, Tag, Tooltip, Typography } from "antd";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { API } from "../../../services/api";
import { textPath } from "../texts";
import PageHeader from "../../../components/PageHeader";

interface Concept {
    pref: Record<string, string>
    alt?: Record<string, string[]>
    definition?: Record<string, string>
    broader: string[]
    top: boolean
    deprecated: boolean
}

interface Digest {
    version: string
    released: string
    concepts: Record<string, Concept>
}

// One act that carries a concept, as the tree is rolled up: the source act's own place in the corpus.
interface Source {
    language: string
    number: string
    position: number
}

interface Corpus {
    acts: { total: number; annotated: number }
    sources: Record<string, Source[]>
    subtree: Record<string, number>
}

export const ontologyUrl = (path: string): string => new URL(path, API).toString()

// The lineage of a concept, root first: its broader chain, walked to the tree's top.
function lineage(id: string, concepts: Record<string, Concept>): string[] {
    const path = [id]
    let current = concepts[id]?.broader.find((broader) => concepts[broader])
    while (current && !path.includes(current)) {
        path.unshift(current)
        current = concepts[current]?.broader.find((broader) => concepts[broader])
    }
    return path
}

export default function Ontology() {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState<string | null>(null);

    const vocabulary = useQuery({
        queryKey: ["ontology", "eurovoc"],
        queryFn: async (): Promise<Digest> => {
            const response = await fetch(ontologyUrl("/ontology/eurovoc.json"));
            if (!response.ok) throw new Error(`Failed to load the vocabulary: ${response.status}`);
            return response.json();
        },
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
    });
    const corpus = useQuery({
        queryKey: ["ontology", "corpus"],
        queryFn: async (): Promise<Corpus> => {
            const response = await fetch(ontologyUrl("/ontology/eurovoc/corpus"));
            if (!response.ok) throw new Error(`Failed to load the concepts' corpus links: ${response.status}`);
            return response.json();
        },
        placeholderData: keepPreviousData,
    });

    const concepts = vocabulary.data?.concepts ?? {};
    const matches = useMemo(() => {
        const query = search.trim().toLowerCase();
        const all = Object.entries(concepts).map(([id, concept]) => ({ id, concept }));
        if (!query) return all.slice(0, 60);
        return all
            .filter(({ id, concept }) => {
                const labels = [...Object.values(concept.pref), ...(concept.alt ? Object.values(concept.alt).flat() : [])]
                return id.includes(query) || labels.some((label) => label.toLowerCase().includes(query))
            })
            .slice(0, 200);
    }, [concepts, search]);

    const row = selected ? concepts[selected] : undefined;
    const sources = selected && corpus.data ? (corpus.data.sources[selected] ?? []) : [];
    const ancestors = selected ? lineage(selected, concepts) : [];

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.ontology.heading")}
                actions={
                    <>
                        <Space wrap>
                            <Input.Search
                                className="w-72"
                                placeholder={t("backoffice.ontology.search")}
                                allowClear
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                            {corpus.data && (
                                <Tooltip title={t("backoffice.ontology.coverageExplains")}>
                                    <Typography.Text type="secondary">
                                        {t("backoffice.ontology.coverage", { annotated: corpus.data.acts.annotated, total: corpus.data.acts.total })}
                                    </Typography.Text>
                                </Tooltip>
                            )}
                        </Space>
                    </>
                }
            />
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 grow min-h-0">
                <div className="flex flex-col gap-2 min-h-0">
                    {vocabulary.isError && <Alert type="error" showIcon message={(vocabulary.error as Error).message} />}
                    <Table<{ id: string; concept: Concept }>
                        rowKey="id"
                        size="small"
                        scroll={{ x: "max-content", y: "55vh" }}
                        loading={vocabulary.isPending || corpus.isFetching}
                        dataSource={matches}
                        rowClassName={(record) => (record.id === selected ? "bg-[var(--accent-soft)]" : "")}
                        pagination={false}
                        onRow={(record) => ({ onClick: () => setSelected(record.id) })}
                        columns={[
                            {
                                title: t("backoffice.ontology.concept"),
                                render: (_, { concept }) => (
                                    <span dir="auto">
                                        {concept.pref.en ?? concept.pref.fr ?? "–"}
                                        {concept.deprecated && (
                                            <Tag className="ms-2" color="default">
                                                {t("backoffice.ontology.deprecated")}
                                            </Tag>
                                        )}
                                    </span>
                                ),
                            },
                            {
                                title: "FR",
                                render: (_, { concept }) => <span dir="auto">{concept.pref.fr ?? "–"}</span>,
                            },
                            {
                                title: "id",
                                render: (_, { id }) => (
                                    <Typography.Text className="font-mono text-xs" copyable={{ text: `http://eurovoc.europa.eu/${id}` }}>
                                        {id}
                                    </Typography.Text>
                                ),
                            },
                            {
                                align: "end",
                                title: t("backoffice.ontology.acts"),
                                render: (_, { id }) => (corpus.data ? corpus.data.subtree[id] ?? 0 : undefined),
                            },
                        ]}
                    />
                </div>
                <div className="flex flex-col gap-4">
                    {!row ? (
                        <Empty className="mt-16" description={t("backoffice.ontology.pick")} />
                    ) : (
                        <>
                            <Descriptions
                                size="small"
                                column={1}
                                items={[
                                    {
                                        key: "label",
                                        label: t("backoffice.ontology.label"),
                                        children: (
                                            <span dir="auto" className="text-base">
                                                {row.pref.ar ?? row.pref.en ?? row.pref.fr}
                                            </span>
                                        ),
                                    },
                                    { key: "english", label: "EN", children: <span dir="auto">{row.pref.en ?? "–"}</span> },
                                    { key: "french", label: "FR", children: <span dir="auto">{row.pref.fr ?? "–"}</span> },
                                    ...(row.alt?.en
                                        ? [{ key: "enAlt", label: t("backoffice.ontology.alternatives"), children: <span>{row.alt.en!.join(" · ")}</span> }]
                                        : []),
                                    ...(row.definition
                                        ? [
                                              Object.entries(row.definition).map(([language, text]) => ({
                                                  key: `definition-${language}`,
                                                  label: t("backoffice.ontology.definition"),
                                                  children: <span dir={language === "en" ? "ltr" : "rtl"}>{text}</span>,
                                              })),
                                          ]
                                        : []),
                                    {
                                        key: "lineage",
                                        label: t("backoffice.ontology.lineage"),
                                        children: (
                                            <span className="font-mono text-xs">
                                                {ancestors.map((id) => concepts[id]?.pref.en ?? id).join(" › ")}
                                            </span>
                                        ),
                                    },
                                    {
                                        key: "iri",
                                        label: "IRI",
                                        children: (
                                            <Typography.Text className="font-mono text-xs" copyable>
                                                http://eurovoc.europa.eu/{selected}
                                            </Typography.Text>
                                        ),
                                    },
                                ].flat()}
                            />
                            <div className="flex flex-col gap-2">
                                <Typography.Text strong>
                                    {t("backoffice.ontology.conceptCorpus", { count: corpus.data?.subtree[selected!] ?? 0 })}
                                </Typography.Text>
                                {sources.length === 0 ? (
                                    <Alert
                                        type="info"
                                        showIcon
                                        message={t("backoffice.ontology.noAnnotations")}
                                    />
                                ) : (
                                    <ul className="flex flex-col gap-1 m-0 p-0 list-none">
                                        {sources.map((source) => (
                                            <li key={`${source.language}/${source.number}/${source.position}`}>
                                                <Link to={`${textPath(source.language, source.number, source.position)}?view=akn`}>
                                                    {source.language}/{source.number}/#{source.position}
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
