import { LogoutOutlined, SettingOutlined, UserOutlined } from "@ant-design/icons";
import { Avatar, Button, Dropdown, Skeleton } from "antd";
import { useTranslation } from "react-i18next";
import { useSession } from "../../services/identity";

interface Claims {
    name?: string;
    preferred_username?: string;
    email?: string;
}

function initials(text: string): string {
    const words = text.trim().split(/[\s@._-]+/).filter(Boolean);
    const [first, second] = words;
    return (first && second ? first.charAt(0) + second.charAt(0) : text.slice(0, 2)).toUpperCase();
}

// Who is signed in, and the way out — the same in every experience. Signed out, the way in,
// back to the page it was asked from.
export default function Account() {
    const { t } = useTranslation();
    const { client, identity, checking, signedIn, backoffice, professional } = useSession();

    if (checking) return <Skeleton.Avatar active size="small" />;

    if (!signedIn) {
        return (
            <Button type="text" className="lowercase" icon={<UserOutlined />} onClick={() => client.login({ redirectUri: window.location.href })}>
                {t("common.signIn")}
            </Button>
        );
    }

    const claims = (identity ?? {}) as Claims;
    const name = claims.name ?? claims.preferred_username ?? claims.email ?? "";
    const access = backoffice ? t("account.roles.backoffice") : professional ? t("account.roles.professional") : t("account.roles.reader");

    return (
        <Dropdown
            trigger={["click"]}
            placement="bottomRight"
            menu={{
                items: [
                    {
                        key: "who",
                        type: "group",
                        label: (
                            <div className="flex flex-col py-1 max-w-64">
                                <span className="font-medium text-[var(--ink)] truncate">{name}</span>
                                {claims.email && claims.email !== name && <span className="truncate">{claims.email}</span>}
                                <span className="text-xs">{access}</span>
                            </div>
                        ),
                    },
                    { type: "divider" },
                    {
                        key: "account",
                        icon: <SettingOutlined />,
                        label: t("account.manage"),
                        onClick: () => void client.accountManagement(),
                    },
                    {
                        key: "out",
                        icon: <LogoutOutlined />,
                        label: t("common.signOut"),
                        danger: true,
                        onClick: () => void client.logout({ redirectUri: window.location.origin }),
                    },
                ],
            }}
        >
            <button type="button" aria-label={t("account.menu")} className="flex items-center gap-2 cursor-pointer bg-transparent border-0 p-0 text-[var(--ink)]">
                <Avatar size="small" style={{ background: "var(--accent)", color: "var(--surface)", fontSize: 11 }}>
                    {initials(name || "?")}
                </Avatar>
                <span className="hidden lg:inline max-w-40 truncate">{name}</span>
            </button>
        </Dropdown>
    );
}
