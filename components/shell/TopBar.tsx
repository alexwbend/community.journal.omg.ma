import { ExportOutlined, MenuOutlined } from "@ant-design/icons";
import { Button, Drawer } from "antd";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { API } from "../../services/api";
import { useSession } from "../../services/identity";
import LanguageSwitcher from "../LanguageSwitcher";
import Account from "./Account";
import Brand from "./Brand";

interface Experience {
    to: string;
    label: string;
    external?: boolean;
}

// The experiences of the platform, as the signed-in account may reach them: the public ones,
// the chat once signed in, the backoffice with its role.
function useExperiences(): Experience[] {
    const { t } = useTranslation();
    const { signedIn, backoffice } = useSession();
    return [
        { to: "/explorer", label: t("common.explorer") },
        { to: "/coverage", label: t("common.coverage") },
        { to: "/whitepaper", label: t("common.whitepaper") },
        { to: "/research", label: t("common.research") },
        { to: "/datasets", label: t("common.datasets") },
        ...(signedIn ? [{ to: "/chat", label: t("common.chat") }] : []),
        ...(backoffice ? [{ to: "/backoffice", label: t("common.backoffice") }] : []),
        // The api's Swagger UI (its /docs page); the raw /openapi.yaml stays for machines.
        { to: `${API}/docs`, label: t("common.apiDocumentation"), external: true },
    ];
}

function ExperienceLink({ experience, stacked, onNavigate }: { experience: Experience; stacked?: boolean; onNavigate?: () => void }) {
    const base = stacked
        ? "block px-3 py-2 rounded-[var(--radius)] no-underline lowercase text-[15px] font-[family-name:var(--font-ui)]"
        : "relative no-underline whitespace-nowrap lowercase text-[15px] font-[family-name:var(--font-ui)]";
    if (experience.external) {
        return (
            <a href={experience.to} target="_blank" rel="noopener noreferrer" className={`${base} !text-[var(--muted)] hover:!text-[var(--ink)] inline-flex items-center gap-1.5`}>
                {experience.label}
                <ExportOutlined className="text-[10px]" />
            </a>
        );
    }
    return (
        <NavLink
            to={experience.to}
            onClick={onNavigate}
            className={({ isActive }) =>
                `${base} ${isActive ? "!text-[var(--ink)]" : "!text-[var(--muted)] hover:!text-[var(--ink)]"} ${
                    isActive && stacked ? "bg-[var(--accent-soft)]" : ""
                }`
            }
        >
            {({ isActive }) => (
                <>
                    {experience.label}
                    {isActive && !stacked && <span className="absolute inset-x-0 -bottom-1 h-px bg-[var(--ink)]" />}
                </>
            )}
        </NavLink>
    );
}

// The bar every experience opens with. `leading` takes the place of a page's own menu button
// (the backoffice's sidebar on narrow screens); `label` names the experience beside the brand.
export default function TopBar({ leading, label }: { leading?: ReactNode; label?: string }) {
    const { t } = useTranslation();
    const experiences = useExperiences();
    const [open, setOpen] = useState(false);

    return (
        <header className="shrink-0 border-b border-[var(--line)] bg-[var(--bg)]">
            <div className="w-full max-w-[1120px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
                {leading}
                <Brand label={label} />
                <nav aria-label={t("shell.experiences")} className="hidden md:flex flex-wrap items-center gap-x-6 gap-y-2 ms-auto">
                    {experiences.map((experience) => (
                        <ExperienceLink key={experience.to} experience={experience} />
                    ))}
                </nav>
                <div className="flex items-center gap-3 ms-auto md:ms-0">
                    <LanguageSwitcher />
                    <Account />
                    <a
                        href="https://omg.ma/join"
                        className="hidden sm:inline-block px-4 py-2 border border-[var(--line)] rounded-md !text-[var(--ink)] hover:!border-[var(--ink)] no-underline lowercase text-[15px] font-[family-name:var(--font-ui)]"
                    >
                        {t("shell.join")}
                    </a>
                    <Button
                        className="md:!hidden"
                        type="text"
                        icon={<MenuOutlined />}
                        aria-label={t("shell.menu")}
                        onClick={() => setOpen(true)}
                    />
                </div>
            </div>
            <Drawer open={open} onClose={() => setOpen(false)} placement="right" size={280} title={<Brand />}>
                <nav aria-label={t("shell.experiences")} className="flex flex-col gap-1">
                    {experiences.map((experience) => (
                        <ExperienceLink key={experience.to} experience={experience} stacked onNavigate={() => setOpen(false)} />
                    ))}
                    <a href="https://omg.ma/join" className="block mt-3 px-4 py-2 border border-[var(--line)] rounded-md !text-[var(--ink)] no-underline lowercase text-[15px] text-center">
                        {t("shell.join")}
                    </a>
                </nav>
            </Drawer>
        </header>
    );
}
