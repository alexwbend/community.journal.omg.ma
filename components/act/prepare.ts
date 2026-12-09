// The act's rendered html (the fragment /akns/…/akn.html serves) made ready to read: the table of
// contents read from its headings and article anchors, a copy-link button on each of them, wide
// tables wrapped to scroll on their own, and every reference to another act stripped of the href
// that would 404 (refs.ts resolves them on demand).

export interface Heading {
    id: string;
    // The number as printed ("المادة 3", "Article 3") and the heading beside it, if any.
    num: string;
    title: string;
    // 0 for the outermost structure; articles sit one level below the structure that holds them.
    level: number;
    article: boolean;
}

// The structural containers of an act, from the widest.
const STRUCTURE = ".akn-book, .akn-tome, .akn-part, .akn-title, .akn-chapter, .akn-section, .akn-subsection, .akn-hcontainer[data-name=annex]";
const ARTICLE = ".akn-article";
// What is quoted (an amendment's new text) is not the act's own structure.
const QUOTED = ".akn-quotedStructure";

const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

function child(element: Element, selector: string): Element | null {
    return [...element.children].find((candidate) => candidate.matches(selector)) ?? null;
}

export interface Prepared {
    html: string;
    headings: Heading[];
}

export function prepare(html: string, copyLabel: string): Prepared {
    const document = new DOMParser().parseFromString(html, "text/html");
    const headings: Heading[] = [];

    for (const element of document.body.querySelectorAll<HTMLElement>(`${STRUCTURE}, ${ARTICLE}`)) {
        if (!element.id || element.closest(QUOTED)) continue;
        const article = element.matches(ARTICLE);
        const num = clean(child(element, ".akn-num")?.textContent);
        const title = clean(child(element, ".akn-heading")?.textContent);
        // A container without a number or a title (a bare annex) has nothing to list.
        if (!num && !title) continue;
        let level = 0;
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            if (parent.matches(STRUCTURE) && !parent.closest(QUOTED) && child(parent, ".akn-num, .akn-heading")) level += 1;
        }
        headings.push({ id: element.id, num, title, level: Math.min(level, 4), article });

        const button = document.createElement("button");
        button.type = "button";
        button.className = "act-anchor";
        button.dataset.anchor = element.id;
        button.title = copyLabel;
        button.setAttribute("aria-label", copyLabel);
        button.textContent = "#";
        const target = child(element, ".akn-heading") ?? child(element, ".akn-num");
        if (target) target.append(" ", button);
        else element.prepend(button);
    }

    // Tables scroll inside their own wrapper, so a wide one never widens the page.
    for (const table of document.body.querySelectorAll("table")) {
        if (table.parentElement?.classList.contains("act-scroll")) continue;
        const wrapper = document.createElement("div");
        wrapper.className = "act-scroll";
        wrapper.tabIndex = 0;
        table.replaceWith(wrapper);
        wrapper.append(table);
    }

    // A reference carries the address of a work without its date (/akn/ma/act/loi/50-25): nothing
    // a browser can open. It loses its href and becomes a control that resolves itself when asked.
    for (const link of document.body.querySelectorAll<HTMLAnchorElement>("a.akn-ref")) {
        const reference = link.dataset.href ?? link.getAttribute("href");
        link.removeAttribute("href");
        if (!reference) continue;
        link.dataset.ref = reference;
        link.dataset.state = "idle";
        link.setAttribute("role", "link");
        link.tabIndex = 0;
    }

    return { html: document.body.innerHTML, headings };
}
