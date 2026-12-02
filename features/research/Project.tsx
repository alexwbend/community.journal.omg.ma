import { useQuery } from "@tanstack/react-query";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { API } from "../../services/api";
import Layout from "../site/Layout";
import NotFound from "../NotFound";

// A research project as its single resource serves it (JSON:API, see openapi.yaml): the fields of
// its card, and `body` — the project's page, in markdown — which the lists omit.
interface Project {
    id: string;
    attributes: {
        title: string;
        description: string | null;
        url: string | null;
        body: string | null;
        active: boolean;
        position: number;
    };
}

// Why a load failed: 404 is "there is no such page" (shown as the site's 404), anything else is a
// refusal to report instead.
class Failure extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
    }
}

async function project(id: string): Promise<Project> {
    const response = await fetch(new URL(`/research-projects/${id}`, API), { headers: { Accept: "application/vnd.api+json" } });
    const document = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Failure(response.status, document?.errors?.[0]?.detail ?? `Failed to load the research project: ${response.status}`);
    }
    // The document's data is the project; everything else (jsonapi, links) is the document.
    return document.data as Project;
}

export default function ProjectPage() {
    const { t } = useTranslation();
    const { id = "" } = useParams();
    const query = useQuery({ queryKey: ["research", "single", id], queryFn: () => project(id), retry: false });

    if (query.isError) {
        const failure = query.error as Failure;
        if (failure.status === 404) return <NotFound />;
        return (
            <Layout>
                <p className="text-red-500">{t("research.unavailable")}</p>
            </Layout>
        );
    }

    // An inactive project has no page on the site, as it has no card on the research page.
    if (query.isSuccess && !query.data.attributes.active) return <NotFound />;
    if (!query.isSuccess) return null;

    const { title, description, url, body } = query.data.attributes;
    return (
        <Layout>
            <section className="flex flex-col gap-6 max-w-3xl">
                <Link to="/research" className="text-neutral-500">{t("research.back")}</Link>
                <h1 dir="auto" className="text-3xl font-bold">{title}</h1>
                {body ? (
                    <div className="markdown" dir="auto">
                        <Markdown remarkPlugins={[remarkGfm]}>{body}</Markdown>
                    </div>
                ) : (
                    description && <p dir="auto" className="text-xl leading-relaxed">{description}</p>
                )}
                {url && <div><Button href={url}>{t("research.more")}</Button></div>}
            </section>
        </Layout>
    );
}
