import { ArrowLeftOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";
import { Link } from "react-router";

// The head of every page: where it sits (`back`), what it is (`title`, and what qualifies it right
// beside it: an edition, a count, a filter), a line on what it is for, and what can be done from
// it. One shape, so every surface reads the same way.
export default function PageHeader({
    title,
    back,
    meta,
    description,
    actions,
    size = "page",
}: {
    title: ReactNode;
    back?: { to: string; label: ReactNode };
    meta?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    size?: "page" | "hero";
}) {
    return (
        <header className="flex flex-col gap-3">
            {back && (
                <Link to={back.to} className="inline-flex items-center gap-1.5 label !text-[var(--muted)] hover:!text-[var(--ink)] self-start no-underline">
                    <ArrowLeftOutlined className="text-xs rtl:rotate-180" />
                    {back.label}
                </Link>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
                    <h1
                        dir="auto"
                        className={size === "hero" ? "m-0 text-[28px] md:text-[40px] leading-[1.25] italic font-medium tracking-[-0.01em]" : "m-0 text-2xl font-medium leading-snug"}
                    >
                        {title}
                    </h1>
                    {meta}
                </div>
                {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {description && (
                <p className={`m-0 text-[var(--muted)] max-w-3xl ${size === "hero" ? "text-[19px] md:text-[21px] leading-[1.6]" : ""}`}>{description}</p>
            )}
        </header>
    );
}
