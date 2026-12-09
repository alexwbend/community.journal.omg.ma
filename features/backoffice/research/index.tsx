import { API } from "../../../services/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DownOutlined, PlusOutlined, UpOutlined } from "@ant-design/icons";
import { Button, Form, Input, message, Modal, Popconfirm, Switch, Table, Tag } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../../services/i18n/format";
import PageHeader from "../../../components/PageHeader";

// A research project as the api lists it (JSON:API resource, see openapi.yaml): what
// journal.omg.ma itself researches, shown on the research page while `active` is set.
interface Project {
    id: string;
    attributes: {
        title: string;
        description: string | null;
        url: string | null;
        active: boolean;
        position: number;
        createdAt: string;
        updatedAt: string;
    };
}

interface Page {
    data: Project[];
}

// What the form holds whole: the api's writeable attributes, url and description kept as strings
// here and sent as null when empty (a research project carries them, but needs none). `body` is
// its page — markdown, edited here, rendered on the site.
interface Draft {
    title: string;
    description: string;
    url: string;
    body: string;
    active: boolean;
}

// One change to a research project, told as a JSON:API document ({ type, attributes } on create,
// { id, type, attributes } on change): the api is their writer, this screen its only caller.
async function call(path: string, method: "POST" | "PATCH" | "DELETE", data?: Record<string, unknown>): Promise<void> {
    const response = await fetch(new URL(path, API), {
        method,
        headers: { "Content-Type": "application/json", Accept: "application/vnd.api+json" },
        ...(data === undefined ? {} : { body: JSON.stringify({ data }) }),
    });
    if (response.ok) return;
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.errors?.[0]?.detail ?? `The api refused the change: ${response.status}`);
}

export default function Research() {
    const { t } = useTranslation();
    const format = useFormat();
    const navigation = useQueryClient();
    const [form] = Form.useForm<Draft>();
    // undefined: closed; null: creating; a project: editing it.
    const [editing, setEditing] = useState<Project | null | undefined>(undefined);

    // The list is short and plainly one page, so ordering trades a project with its neighbour
    // right away; its work is done when the rows return in their new order.
    const query = useQuery({
        queryKey: ["research", "backoffice"],
        queryFn: async (): Promise<Page> => {
            const url = new URL("/research-projects", API);
            url.search = new URLSearchParams({ sort: "position", "page[size]": "100" }).toString();
            const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.errors?.[0]?.detail ?? `Failed to load the research projects: ${response.status}`);
            return body;
        },
    });

    // Create and edit are one save: the api takes whatever attributes the document carries, and
    // ours carries all four whole, so the page follows the form exactly.
    const save = useMutation({
        mutationFn: async ({ project, draft }: { project: Project | null; draft: Draft }) => {
            const attributes = {
                title: draft.title.trim(),
                description: draft.description.trim() || null,
                url: draft.url.trim() || null,
                body: draft.body.trim() || null,
                active: draft.active,
            };
            await call(project ? `/research-projects/${project.id}` : "/research-projects", project ? "PATCH" : "POST", {
                ...(project ? { id: project.id } : {}),
                type: "research-projects",
                attributes,
            });
        },
        onSuccess: () => {
            navigation.invalidateQueries({ queryKey: ["research"] });
            setEditing(undefined);
        },
    });

    // A trade of places: the two projects exchange positions, so the page keeps its projects and
    // only their order changes.
    const move = useMutation({
        mutationFn: async ({ project, neighbour }: { project: Project; neighbour: Project }) => {
            await Promise.all([
                call(`/research-projects/${project.id}`, "PATCH", {
                    id: project.id,
                    type: "research-projects",
                    attributes: { position: neighbour.attributes.position },
                }),
                call(`/research-projects/${neighbour.id}`, "PATCH", {
                    id: neighbour.id,
                    type: "research-projects",
                    attributes: { position: project.attributes.position },
                }),
            ]);
        },
        onSuccess: () => navigation.invalidateQueries({ queryKey: ["research"] }),
    });

    // Deleting erases the project for good; deactivating only hides it from the research page.
    const remove = useMutation({
        mutationFn: (project: Project) => call(`/research-projects/${project.id}`, "DELETE"),
        onSuccess: () => navigation.invalidateQueries({ queryKey: ["research"] }),
    });

    const rows = query.data?.data ?? [];
    const last = rows.length - 1;

    // The form shows the whole project, `body` included, which the table's list omits (the site's
    // does too): so it opens on the single resource.
    async function open(project: Project) {
        const response = await fetch(new URL(`/research-projects/${project.id}`, API), { headers: { Accept: "application/vnd.api+json" } });
        const document = await response.json().catch(() => ({}));
        if (!response.ok) {
            message.error(document?.errors?.[0]?.detail ?? t("backoffice.research.loadFailed"));
            return;
        }
        const attributes = document.data.attributes;
        form.setFieldsValue({
            title: attributes.title,
            description: attributes.description ?? "",
            url: attributes.url ?? "",
            body: attributes.body ?? "",
            active: attributes.active,
        });
        setEditing(project);
    }

    return (
        <div className="h-full flex flex-col gap-6">
            <PageHeader
                title={t("backoffice.research.heading")}
                description={t("backoffice.research.note")}
                actions={
                    <>
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => {
                                form.setFieldsValue({ title: "", description: "", url: "", body: "", active: true });
                                setEditing(null);
                            }}
                        >
                            {t("backoffice.research.add")}
                        </Button>
                    </>
                }
            />
            <Table<Project>
                rowKey="id"
                size="middle"
                scroll={{ x: "max-content" }}
                loading={query.isFetching}
                dataSource={query.data?.data}
                locale={query.isError ? { emptyText: (query.error as Error).message } : undefined}
                pagination={false}
                columns={[
                    {
                        title: t("backoffice.research.order"),
                        render: (_, project, index) => (
                            <div className="flex items-center gap-1">
                                <Button
                                    size="small"
                                    aria-label={t("backoffice.research.up")}
                                    disabled={index === 0 || move.isPending}
                                    icon={<UpOutlined />}
                                    onClick={() => move.mutate({ project, neighbour: rows[index - 1]! })}
                                />
                                <Button
                                    size="small"
                                    aria-label={t("backoffice.research.down")}
                                    disabled={index === last || move.isPending}
                                    icon={<DownOutlined />}
                                    onClick={() => move.mutate({ project, neighbour: rows[index + 1]! })}
                                />
                                <span className="text-[var(--muted)] ms-2">{project.attributes.position}</span>
                            </div>
                        ),
                    },
                    {
                        title: t("backoffice.research.title"),
                        render: (_, { attributes }) => <div dir="auto" className="max-w-md font-medium">{attributes.title}</div>,
                    },
                    {
                        title: t("backoffice.research.description"),
                        render: (_, { attributes }) =>
                            attributes.description ? (
                                <div dir="auto" className="max-w-xl truncate">{attributes.description}</div>
                            ) : (
                                "–"
                            ),
                    },
                    {
                        title: t("backoffice.research.url"),
                        render: (_, { attributes }) =>
                            attributes.url ? (
                                <a href={attributes.url} target="_blank" rel="noreferrer">
                                    <span dir="ltr" className="block max-w-xs truncate">{attributes.url}</span>
                                </a>
                            ) : (
                                "–"
                            ),
                    },
                    {
                        title: t("backoffice.research.state"),
                        render: (_, { attributes }) => (
                            <Tag color={attributes.active ? "green" : "default"} className="me-0">
                                {t(`backoffice.research.states.${attributes.active ? "active" : "inactive"}`)}
                            </Tag>
                        ),
                    },
                    {
                        title: t("backoffice.research.updated"),
                        render: (_, { attributes }) => format.day(attributes.updatedAt),
                    },
                    {
                        render: (_, project) => (
                            <div className="flex gap-2">
                                <Button
                                    size="small"
                                    onClick={() => void open(project)}
                                >
                                    {t("backoffice.research.edit")}
                                </Button>
                                <Popconfirm
                                    title={t("backoffice.research.deleteConfirm")}
                                    onConfirm={() => remove.mutate(project)}
                                >
                                    <Button size="small" danger disabled={remove.isPending}>
                                        {t("backoffice.research.delete")}
                                    </Button>
                                </Popconfirm>
                            </div>
                        ),
                    },
                ]}
            />
            <Modal
                open={editing !== undefined}
                title={editing ? t("backoffice.research.editTitle") : t("backoffice.research.createTitle")}
                okText={t("backoffice.research.save")}
                confirmLoading={save.isPending}
                onCancel={() => setEditing(undefined)}
                onOk={() =>
                    form
                        .validateFields()
                        .then((draft) => save.mutate({ project: editing ?? null, draft }, { onSuccess: () => setEditing(undefined) }))
                        .catch(() => undefined)
                }
            >
                <Form form={form} layout="vertical" className="mt-4">
                    <Form.Item
                        name="title"
                        label={t("backoffice.research.title")}
                        rules={[{ required: true, whitespace: true, message: t("backoffice.research.titleRequired") }]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item name="description" label={t("backoffice.research.description")}>
                        <Input.TextArea rows={3} />
                    </Form.Item>
                    <Form.Item
                        name="url"
                        label={t("backoffice.research.url")}
                        rules={[{ type: "url", message: t("backoffice.research.urlInvalid") }]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item name="body" label={t("backoffice.research.body")}>
                        <Input.TextArea rows={10} className="font-mono" />
                    </Form.Item>
                    <Form.Item name="active" label={t("backoffice.research.active")} valuePropName="checked">
                        <Switch />
                    </Form.Item>
                </Form>
                {save.isError && <p className="text-[var(--fail)]">{(save.error as Error).message}</p>}
            </Modal>
        </div>
    );
}
