import { useQuery } from "@tanstack/react-query";
import { Button, Card } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { API } from "../../services/api";
import Layout from "../site/Layout";
import PageHeader from "../../components/PageHeader";

// A research project as the api lists it (JSON:API resource, see openapi.yaml): what journal.omg.ma
// itself researches, as the backoffice maintains it.
interface Project {
    id: string;
    attributes: {
        title: string;
        description: string | null;
        url: string | null;
        active: boolean;
        position: number;
    };
}

interface Page {
    data: Project[];
}

// The projects the research page lists — the active ones, in the order the backoffice keeps them.
async function projects(): Promise<Page> {
    const url = new URL("/research-projects", API);
    url.search = new URLSearchParams({ "filter[active]": "true", sort: "position", "page[size]": "100" }).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load the research projects: ${response.status}`);
    return body;
}

export default function Research() {
    const { t } = useTranslation();
    const query = useQuery({ queryKey: ["research", "active"], queryFn: projects, retry: false });

    return (
        <Layout>
            <PageHeader size="hero" title={t("research.heading")} description={t("research.lead")} />
            {query.isError ? (
                <p className="text-[var(--fail)]">{t("research.unavailable")}</p>
            ) : query.isSuccess && query.data.data.length === 0 ? (
                <p className="text-[var(--muted)]">{t("research.none")}</p>
            ) : (
                <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {query.data?.data.map((project) => (
                        <Card
                            key={project.id}
                            title={<Link to={`/research/${project.id}`}><span dir="auto">{project.attributes.title}</span></Link>}
                        >
                            <div className="flex flex-col gap-4 items-start">
                                {project.attributes.description && <p dir="auto">{project.attributes.description}</p>}
                                {project.attributes.url && <Button href={project.attributes.url}>{t("research.more")}</Button>}
                            </div>
                        </Card>
                    ))}
                </section>
            )}
        </Layout>
    );
}
