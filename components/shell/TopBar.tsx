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
        ? "block px-3 py-2 rounded-[var(--radius)] no-underline"
        : "relative px-1 py-5 no-underline whitespace-nowrap";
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
                `${base} ${isActive ? "!text-[var(--ink)] font-medium" : "!text-[var(--muted)] hover:!text-[var(--ink)]"} ${
                    isActive && stacked ? "bg-[var(--accent-soft)]" : ""
                }`
            }
        >
            {({ isActive }) => (
                <>
                    {experience.label}
                    {isActive && !stacked && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--accent)]" />}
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
        <header className="sticky top-0 z-20 h-16 shrink-0 flex items-center gap-4 px-4 md:px-6 border-b border-[var(--line)] bg-[var(--surface)]">
            {leading}
            <Brand label={label} />
            <nav aria-label={t("shell.experiences")} className="hidden md:flex items-center gap-6 ms-6 h-full">
                {experiences.map((experience) => (
                    <ExperienceLink key={experience.to} experience={experience} />
                ))}
            </nav>
            <div className="ms-auto flex items-center gap-2">
                <LanguageSwitcher />
                <Account />
                <Button
                    className="md:!hidden"
                    type="text"
                    icon={<MenuOutlined />}
                    aria-label={t("shell.menu")}
                    onClick={() => setOpen(true)}
                />
            </div>
            <Drawer open={open} onClose={() => setOpen(false)} placement="right" size={280} title={<Brand />}>
                <nav aria-label={t("shell.experiences")} className="flex flex-col gap-1">
                    {experiences.map((experience) => (
                        <ExperienceLink key={experience.to} experience={experience} stacked onNavigate={() => setOpen(false)} />
                    ))}
                </nav>
            </Drawer>
        </header>
    );
}
