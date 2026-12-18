import type { ReactNode } from "react";

/* An empty or missing page in omg.ma's style: a mono label, a serif line, a link - no illustration. */
export default function Unavailable(properties: { label?: ReactNode; title: ReactNode; text?: ReactNode; extra?: ReactNode }) {
    return (
        <section className="py-24 px-6 flex flex-col items-center text-center gap-3">
            {properties.label && <span className="label">{properties.label}</span>}
            <h1 className="text-[24px] md:text-[28px] leading-snug italic font-medium" style={{ fontFamily: "var(--font-serif, 'Source Serif 4', Georgia, serif)" }}>
                {properties.title}
            </h1>
            {properties.text && <p className="max-w-[560px] text-[17px] leading-[1.6]" style={{ color: "var(--muted)" }}>{properties.text}</p>}
            {properties.extra && <div className="mt-3">{properties.extra}</div>}
        </section>
    );
}
