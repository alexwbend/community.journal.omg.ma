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

// The open flags a text carries (attributes.checks — what the checks core ran on its body came to
// be) are rendered by FlagTag (../flags/tags): the rule's name, coloured by its severity.}
