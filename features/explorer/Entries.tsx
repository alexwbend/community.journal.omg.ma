import { List, Tag } from "antd";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useFormat } from "../../services/i18n/format";
import { issuePath, textPath, type Entry } from "./api";

// The name of a type of text in the current language; the types are stored as French words.
export function useTypeName() {
    const { i18n } = useTranslation();
    return (type: string) => {
        const key = `common.types.${type}`;
        return i18n.exists(key) ? i18n.t(key as never) : type;
    };
}

interface Properties {
    entries: Entry[] | undefined;
    loading: boolean;
    // Whether each entry names its issue (search results), or sits under it already (an issue's contents).
    issue?: boolean;
    pagination?: { current: number; pageSize: number; total: number | undefined; onChange: (page: number) => void };
}

// Entries as a reader meets them: what each text is, and a way in when the text is available.
export default function Entries(properties: Properties) {
    const { t } = useTranslation();
    const format = useFormat();
    const typeName = useTypeName();

    return (
        <List<Entry>
            loading={properties.loading}
            dataSource={properties.entries}
            pagination={
                properties.pagination && (properties.pagination.total ?? 0) > properties.pagination.pageSize
                    ? { ...properties.pagination, showSizeChanger: false, align: "center" }
                    : false
            }
            renderItem={({ attributes, relationships }) => {
                const available = relationships.text.data !== null;
                const title = attributes.title ?? t("explorer.untitled");
                return (
                    <List.Item>
                        <div className="flex flex-col gap-1 min-w-0 w-full">
                            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
                                {attributes.type && <Tag className="me-0">{typeName(attributes.type)}</Tag>}
                                {attributes.textNumber && <span dir="ltr">{attributes.textNumber}</span>}
                                {attributes.date && <span>{format.day(attributes.date)}</span>}
                                {properties.issue && (
                                    <Link to={issuePath(attributes.language, attributes.issue)}>
                                        {t("explorer.issueNumber", { number: attributes.issue })}
                                    </Link>
                                )}
                                <span>{t("explorer.page", { page: attributes.printedStart })}</span>
                            </div>
                            <div dir="auto" className="text-base">
                                {available ? (
                                    <Link to={textPath(attributes.language, attributes.issue, attributes.position)}>{title}</Link>
                                ) : (
                                    <span>{title}</span>
                                )}
                            </div>
                            {!available && <span className="text-xs text-[var(--muted)]">{t("explorer.notAvailable")}</span>}
                        </div>
                    </List.Item>
                );
            }}
        />
    );
}
