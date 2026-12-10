// The regulatory watch (RFC-0002): an organization's window over the regulator portals. The page
// resolves the account's organizations first (creating one when there is none yet), then shows
// the inbox, the digest and the watchlists of the chosen one. Identity is Keycloak's; the
// organization's role is the api's (membership), read here only to hide what it would refuse.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Empty, Form, Input, Select, Spin, Tabs } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import PageHeader from "../../../components/PageHeader";
import { useSession } from "../../../services/identity";
import Digest from "./Digest";
import Inbox from "./Inbox";
import Watchlists from "./Watchlists";
import { createOrganization, organizations } from "./api";

const CHOSEN = "regulatory.organization";

export default function Regulatory() {
    const { t } = useTranslation();
    const { client, checking, signedIn } = useSession();
    const [token, setToken] = useState("");
    const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(CHOSEN));
    const clientQuery = useQueryClient();

    // The access token, refreshed once before the first call; the api verifies it.
    useEffect(() => {
        if (!signedIn) return;
        let live = true;
        client.updateToken(30).then(() => {
            if (live) setToken(client.token ?? "");
        });
        return () => {
            live = false;
        };
    }, [signedIn, client]);

    const list = useQuery({ queryKey: ["regulatory", "organizations"], queryFn: () => organizations(token), enabled: Boolean(token) });

    const created = useMutation({
        mutationFn: (values: { slug: string; name: string }) => createOrganization(token, values.slug.trim(), values.name.trim()),
        onSuccess: (answer) => {
            localStorage.setItem(CHOSEN, answer.data.attributes.slug);
            setChosen(answer.data.attributes.slug);
            clientQuery.invalidateQueries({ queryKey: ["regulatory"] });
        },
    });

    if (checking) return <Spin />;
    if (!signedIn) return <Empty description={t("backoffice.regulatory.signIn")} />;
    if (!token || list.isLoading) return <Spin />;

    const rows = list.data?.data ?? [];
    const current = rows.find((row) => row.id === chosen) ?? rows[0];

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.regulatory.heading")}
                description={t("backoffice.regulatory.lead")}
                meta={
                    rows.length > 1 && (
                        <Select
                            value={current?.id}
                            onChange={(value) => {
                                localStorage.setItem(CHOSEN, value);
                                setChosen(value);
                            }}
                            options={rows.map((row) => ({ value: row.id, label: row.attributes.name }))}
                            style={{ minWidth: 200 }}
                        />
                    )
                }
            />

            {rows.length === 0 ? (
                <div className="max-w-md flex flex-col gap-3">
                    <strong>{t("backoffice.regulatory.onboarding")}</strong>
                    <Form layout="vertical" onFinish={(values) => created.mutate(values)}>
                        <Form.Item name="name" label={t("backoffice.regulatory.name")} rules={[{ required: true }]}>
                            <Input />
                        </Form.Item>
                        <Form.Item
                            name="slug"
                            label={t("backoffice.regulatory.slug")}
                            rules={[{ required: true }, { pattern: /^[a-z0-9][a-z0-9-]{1,62}$/, message: t("backoffice.regulatory.slugRule") }]}
                        >
                            <Input placeholder="my-company" dir="ltr" />
                        </Form.Item>
                        <Button type="primary" htmlType="submit" loading={created.isPending}>
                            {t("backoffice.regulatory.create")}
                        </Button>
                    </Form>
                </div>
            ) : (
                current && (
                    <Tabs
                        items={[
                            { key: "inbox", label: t("backoffice.regulatory.tabs.inbox"), children: <Inbox token={token} slug={current.id} /> },
                            { key: "digest", label: t("backoffice.regulatory.tabs.digest"), children: <Digest token={token} slug={current.id} /> },
                            {
                                key: "watchlists",
                                label: t("backoffice.regulatory.tabs.watchlists"),
                                children: <Watchlists token={token} slug={current.id} role={current.attributes.role} />,
                            },
                        ]}
                    />
                )
            )}
        </div>
    );
}
