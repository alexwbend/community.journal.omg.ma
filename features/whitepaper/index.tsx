import { Button } from "antd";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import { Link } from "react-router";
import remarkGfm from "remark-gfm";
import PageHeader from "../../components/PageHeader";
import { API } from "../../services/api";
import Layout from "../site/Layout";
import ar from "./content/ar.md?raw";
import en from "./content/en.md?raw";
import fr from "./content/fr.md?raw";

const SOURCE_CODE = "https://github.com/openmoroccangovernment/journal.omg.ma";

// The whitepaper is a document, not a screen of labels: its prose lives in one markdown file per
// language, beside this page, and the page's chrome (title, lead) in the i18n locales. A language
// without a file falls back to French, the site's fallback.
const CONTENT: Record<string, string> = { ar, en, fr };

export default function Whitepaper() {
    const { t, i18n } = useTranslation();
    const language = (i18n.resolvedLanguage ?? i18n.language ?? "fr").slice(0, 2);

    return (
        <Layout>
            <PageHeader
                size="hero"
                back={{ to: "/", label: t("common.home") }}
                title={t("whitepaper.heading")}
                description={t("whitepaper.lead")}
            />
            <article className="markdown max-w-3xl" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
                <Markdown remarkPlugins={[remarkGfm]}>{CONTENT[language] ?? fr}</Markdown>
            </article>
            <section className="flex flex-col gap-4">
                <p style={{ color: "var(--muted)" }}>{t("whitepaper.more")}</p>
                <div className="flex flex-wrap gap-3">
                    <Link to="/explorer"><Button type="primary">{t("common.explorer")}</Button></Link>
                    <Link to="/coverage"><Button>{t("common.coverage")}</Button></Link>
                    <Button href={`${API}/docs`} target="_blank">{t("common.apiDocumentation")}</Button>
                    <Button href={SOURCE_CODE} target="_blank">{t("landing.links.source")}</Button>
                </div>
            </section>
        </Layout>
    );
}
