// The table of contents of an act: its structure and its articles, each a link to its anchor.
import { useEffect, useRef } from "react";
import type { Heading } from "./prepare";

export default function Contents(properties: { headings: Heading[]; active?: string; onGo: (id: string) => void }) {
    const { headings, active, onGo } = properties;
    const current = useRef<HTMLAnchorElement>(null);

    // The list scrolls inside its own column: keep the heading being read in view there.
    useEffect(() => {
        current.current?.scrollIntoView({ block: "nearest" });
    }, [active]);

    return (
        <nav className="act-toc">
            <ul>
                {headings.map((heading) => (
                    <li key={heading.id} data-article={heading.article || undefined} style={{ paddingInlineStart: `${heading.level * 0.75}rem` }}>
                        <a
                            ref={heading.id === active ? current : undefined}
                            href={`#${heading.id}`}
                            aria-current={heading.id === active ? "location" : undefined}
                            onClick={(event) => {
                                event.preventDefault();
                                onGo(heading.id);
                            }}
                        >
                            {heading.num && <span className="act-toc-num">{heading.num}</span>} {heading.title}
                        </a>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
