import { GlobalOutlined } from "@ant-design/icons";
import { Button, Dropdown } from "antd";
import { useTranslation } from "react-i18next";
import { changeLanguage, isLanguage } from "../services/i18n";

// Each language is named in itself.
const options = [
  { label: "العربية", value: "ar" },
  { label: "Français", value: "fr" },
  { label: "English", value: "en" },
] as const;

export default function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const raw = i18n.resolvedLanguage ?? i18n.language;
  const current = isLanguage(raw) ? raw : "ar";
  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        selectable: true,
        selectedKeys: [current],
        items: options.map((option) => ({ key: option.value, label: option.label })),
        onClick: ({ key }) => changeLanguage(key as "ar" | "fr" | "en"),
      }}
    >
      <Button type="text" icon={<GlobalOutlined />} aria-label={t("common.language")}>
        <span className="hidden sm:inline">{options.find((option) => option.value === current)?.label}</span>
      </Button>
    </Dropdown>
  );
}
