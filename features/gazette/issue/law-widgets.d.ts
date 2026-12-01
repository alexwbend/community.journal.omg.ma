// JSX types for the Laws.Africa web components used by the gazette reader (@lawsafrica/law-widgets).
import type { DetailedHTMLProps, HTMLAttributes } from "react";

export interface TOCItem {
    title?: string;
    id?: string;
    href?: string;
    expanded?: boolean;
    children?: TOCItem[];
}

type Element<Properties> = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & Properties;

declare module "react" {
    namespace JSX {
        interface IntrinsicElements {
            "la-akoma-ntoso": Element<{ "frbr-expression-uri"?: string }>;
            "la-table-of-contents": Element<{ items?: TOCItem[] | string; titleFilter?: string; expanded?: boolean }>;
        }
    }
}
