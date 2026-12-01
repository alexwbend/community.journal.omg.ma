import { API } from "../../../services/api";
import { PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, Upload, message } from "antd";
import type { UploadFile } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

async function uploadDocument(file: File): Promise<{ url: string }> {
    const body = new FormData();
    body.append("file", file);
    const response = await fetch(new URL("/document", API), { method: "POST", body });
    if (!response.ok) throw new Error("Upload failed");
    return response.json();
}

export default function Create() {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [fileList, setFileList] = useState<UploadFile[]>([]);
    const queryClient = useQueryClient();

    const { mutate, isPending } = useMutation({
        mutationFn: (file: File) => uploadDocument(file),
        onSuccess: () => {
            message.success(t("backoffice.documents.uploaded"));
            setFileList([]);
            setOpen(false);
            queryClient.invalidateQueries({ queryKey: ["documents"] });
        },
        onError: () => message.error(t("backoffice.documents.uploadFailed")),
    });

    function handleOk() {
        const raw = fileList[0]?.originFileObj;
        if (raw) mutate(raw);
    }

    return (
        <div>
            <Modal
                open={open}
                onCancel={() => setOpen(false)}
                title={t("backoffice.documents.createTitle")}
                centered
                onOk={handleOk}
                okText={t("backoffice.documents.upload")}
                confirmLoading={isPending}
                okButtonProps={{ disabled: fileList.length === 0 }}
            >
                <Upload
                    fileList={fileList}
                    beforeUpload={() => false}
                    onChange={({ fileList: next }) => setFileList(next.slice(-1))}
                    maxCount={1}
                >
                    <Button icon={<UploadOutlined />}>{t("backoffice.documents.selectFile")}</Button>
                </Upload>
            </Modal>
            <Button
                type="primary"
                size="middle"
                icon={<PlusOutlined />}
                onClick={() => setOpen(true)}
            >
                {t("backoffice.documents.create")}
            </Button>
        </div>
    );
}
