import { Tag } from "antd";
import { useTranslation } from "react-i18next";

// The states of a text (core's Text.state, see openapi.yaml).
export const STATES = ["pending", "ok", "review", "needs-vision", "error"] as const;

export type State = (typeof STATES)[number];

const COLORS: Record<State, string> = { pending: "default", ok: "success", review: "warning", "needs-vision": "processing", error: "error" };

// A text's state as a tag, in the current language.
export default function StateTag(properties: { state: State }) {
    const { t } = useTranslation();
    return (
        <Tag color={COLORS[properties.state]} className="me-0">
            {t(`backoffice.texts.states.${properties.state}`)}
        </Tag>
    );
}

// The checks core runs on a body (core/sources/digits.solutions/texts-map.ts, and the texts enricher);
// "other:<note>" carries a free note.
export const CHECKS = ["closing-missing", "opening-unusual", "title-block-missing", "image-pages", "pdf-pages-invalid", "printed-pages-differ"] as const;

// A check as a tag: a known code in the current language, a free note as written.
export function CheckTag(properties: { check: string }) {
    const { t } = useTranslation();
    const { check } = properties;
    const known = (CHECKS as readonly string[]).includes(check);
    return (
        <Tag color="warning" className="me-0 whitespace-normal">
            {known ? t(`backoffice.texts.checks.${check as (typeof CHECKS)[number]}`) : check.replace(/^other:/, "")}
        </Tag>
    );
}
