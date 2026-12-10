// The organization's watchlists: what it watches. Create one from a portal, listing sections and
// title keywords; owners remove them. Matching is the api's (services/regulators/matching.ts).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, Popconfirm, Select, Table, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createWatchlist, deleteWatchlist, watchlists, type Watchlist } from "./api";

export default function Watchlists({ token, slug, role }: { token: string; slug: string; role: "owner" | "member" }) {
    const { t } = useTranslation();
    const client = useQueryClient();
    const [error, setError] = useState<string | null>(null);
    const rows = useQuery({ queryKey: ["regulatory", "watchlists", slug], queryFn: () => watchlists(token, slug) });

    const created = useMutation({
        mutationFn: (attributes: { name: string; portal: string | null; sections: string[]; keywords: string[] }) =>
            createWatchlist(token, slug, attributes),
        onSuccess: () => {
            setError(null);
            client.invalidateQueries({ queryKey: ["regulatory"] });
        },
        onError: (failure) => setError((failure as Error).message),
    });

    const removed = useMutation({
        mutationFn: (id: string) => deleteWatchlist(token, slug, id),
        onSuccess: () => client.invalidateQueries({ queryKey: ["regulatory"] }),
        onError: (failure) => setError((failure as Error).message),
    });

    return (
        <div className="flex flex-col gap-6">
            {error && <Alert type="error" showIcon message={error} />}
            <Form
                layout="inline"
                className="!gap-y-3"
                onFinish={(values: { name: string; portal?: string; sections?: string; keywords?: string }) => {
                    const list = (value?: string) => (value ? value.split(",").map((entry) => entry.trim()).filter(Boolean) : []);
                    created.mutate({ name: values.name.trim(), portal: values.portal ?? null, sections: list(values.sections), keywords: list(values.keywords) });
                }}
            >
                <Form.Item name="name" rules={[{ required: true }]}>
                    <Input placeholder={t("backoffice.regulatory.watchlists.name")} style={{ minWidth: 180 }} />
                </Form.Item>
                <Form.Item name="portal">
                    <Select
                        allowClear
                        placeholder={t("backoffice.regulatory.watchlists.anyPortal")}
                        options={[
                            { value: "bam.ma", label: "Bank Al-Maghrib" },
                            { value: "ammc.ma", label: "AMMC" },
                            { value: "anrt.ma", label: "ANRT" },
                            { value: "acaps.ma", label: "ACAPS" },
                        ]}
                        style={{ minWidth: 170 }}
                    />
                </Form.Item>
                <Form.Item name="sections">
                    <Input placeholder={t("backoffice.regulatory.watchlists.sections")} style={{ minWidth: 190 }} />
                </Form.Item>
                <Form.Item name="keywords">
                    <Input placeholder={t("backoffice.regulatory.watchlists.keywords")} style={{ minWidth: 190 }} />
                </Form.Item>
                <Form.Item>
                    <Button type="primary" htmlType="submit" loading={created.isPending}>
                        {t("backoffice.regulatory.watchlists.create")}
                    </Button>
                </Form.Item>
            </Form>

            <Table<Watchlist>
                rowKey="id"
                size="middle"
                loading={rows.isFetching}
                dataSource={rows.data?.data}
                pagination={false}
                locale={{ emptyText: t("backoffice.regulatory.watchlists.empty") }}
                columns={[
                    { title: t("backoffice.regulatory.watchlists.name"), render: (_, row) => row.attributes.name },
                    {
                        title: t("backoffice.regulatory.watchlists.portal"),
                        render: (_, row) => row.attributes.portal ?? t("backoffice.regulatory.watchlists.anyPortal"),
                    },
                    {
                        title: t("backoffice.regulatory.watchlists.sections"),
                        render: (_, row) => row.attributes.sections.map((entry) => <Tag key={entry}>{entry}</Tag>),
                    },
                    {
                        title: t("backoffice.regulatory.watchlists.keywords"),
                        render: (_, row) => row.attributes.keywords.map((entry) => <Tag key={entry}>{entry}</Tag>),
                    },
                    ...(role === "owner"
                        ? [
                              {
                                  title: "",
                                  render: (_: unknown, row: Watchlist) => (
                                      <Popconfirm title={t("backoffice.regulatory.watchlists.remove")} onConfirm={() => removed.mutate(row.id)}>
                                          <Button danger size="small">
                                              {t("backoffice.regulatory.watchlists.remove")}
                                          </Button>
                                      </Popconfirm>
                                  ),
                              },
                          ]
                        : []),
                ]}
            />
        </div>
    );
}
