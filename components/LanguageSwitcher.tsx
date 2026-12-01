import { Segmented } from "antd";
import { useTranslation } from "react-i18next";
import { changeLanguage, isLanguage } from "../services/i18n";

// Each language is named in itself.
const options = [
  { label: "العربية", value: "ar" },
  { label: "Français", value: "fr" },
  { label: "English", value: "en" },
];

export default function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const current = i18n.resolvedLanguage ?? i18n.language;
  return (
    <Segmented
      size="small"
      aria-label={t("common.language")}
      value={isLanguage(current) ? current : "ar"}
      options={options}
      onChange={(value) => changeLanguage(value as "ar" | "fr" | "en")}
    />
  );
}
