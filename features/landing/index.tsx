import { useQuery } from "@tanstack/react-query";
import { Button, Card } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import LanguageSwitcher from "../../components/LanguageSwitcher";
import { API } from "../../services/api";
import { useFormat } from "../../services/i18n/format";
import { useSession } from "../../services/identity";

const EDITIONS = ["ar", "fr"] as const;

// Number of issues of an edition, from the api (JSON:API meta.total). No figure is kept here.
async function total(language: string): Promise<number> {
    const response = await fetch(`${API}/issues?filter[language]=${language}&page[size]=1`, {
        headers: { Accept: "application/vnd.api+json" },
    });
    if (!response.ok) throw new Error(`Failed to load issues: ${response.status}`);
    const body = await response.json();
    if (typeof body?.meta?.total !== "number") throw new Error("No total");
    return body.meta.total;
}

function Count(properties: { language: (typeof EDITIONS)[number] }) {
    const { t } = useTranslation();
    const format = useFormat();
    const query = useQuery({ queryKey: ["landing", "total", properties.language], queryFn: () => total(properties.language), retry: false });
    // Shown only when the api answered.
    if (!query.isSuccess) return null;
    return (
        <li>
            {t("landing.corpus.count", {
                count: query.data,
                formattedCount: format.number(query.data),
                edition: t(`common.editions.${properties.language}`),
            })}
        </li>
    );
}

export default function Landing() {
    const { t } = useTranslation();
    const { client, signedIn, backoffice } = useSession();

    return (
        <div className="min-h-screen flex flex-col">
            <header className="flex flex-wrap items-center justify-between gap-4 p-4 border-b border-neutral-200">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <span className="font-bold">journal.omg.ma</span>
                    <Link to="/explorer">{t("common.explorer")}</Link>
                    <a href={`${API}/openapi.yaml`}>{t("common.apiDocumentation")}</a>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                    <LanguageSwitcher />
                    {backoffice && <Link to="/backoffice">{t("common.backoffice")}</Link>}
                    {signedIn ? (
                        <Button onClick={() => client.logout({ redirectUri: window.location.origin })}>
                            {t("common.signOut")}
                        </Button>
                    ) : (
                        <Button onClick={() => client.login({ redirectUri: window.location.origin })}>
                            {t("common.signIn")}
                        </Button>
                    )}
                </div>
            </header>
            <main className="grow w-full max-w-5xl mx-auto px-4 py-10 flex flex-col gap-10">
                <section className="flex flex-col gap-4 max-w-3xl">
                    <h1 className="text-3xl font-bold">journal.omg.ma</h1>
                    <p className="text-xl">{t("landing.title")}</p>
                    <p className="leading-relaxed">{t("landing.summary")}</p>
                </section>
                <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <Card title={t("landing.explore.title")}>
                        <div className="flex flex-col gap-4 items-start">
                            <p>{t("landing.explore.text")}</p>
                            <Link to="/explorer"><Button type="primary">{t("landing.explore.action")}</Button></Link>
                        </div>
                    </Card>
                    <Card title={t("landing.build.title")}>
                        <div className="flex flex-col gap-4 items-start">
                            <p>{t("landing.build.text")}</p>
                            <Button href={`${API}/openapi.yaml`}>{t("landing.build.action")}</Button>
                        </div>
                    </Card>
                    <Card title={t("landing.corpus.title")}>
                        <div className="flex flex-col gap-4 items-start">
                            <p>{t("landing.corpus.text")}</p>
                            <ul className="list-disc ps-5">
                                {EDITIONS.map((language) => <Count key={language} language={language} />)}
                            </ul>
                        </div>
                    </Card>
                </section>
            </main>
            <footer className="p-4 border-t border-neutral-200 text-center text-neutral-500">
                <a href="https://omg.ma" className="text-inherit">{t("common.omg")}</a>
            </footer>
        </div>
    );
}
