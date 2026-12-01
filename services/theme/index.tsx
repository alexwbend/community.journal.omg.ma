import { ConfigProvider } from "antd";
import type { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";

import arabic from "antd/lib/locale/ar_EG";
import english from "antd/lib/locale/en_US";
import french from "antd/lib/locale/fr_FR";

const LOCALES = { ar: arabic, fr: french, en: english };

export default function ThemeProvider(properties: PropsWithChildren) {
  const { i18n } = useTranslation();
  const language = (i18n.resolvedLanguage ?? i18n.language) as keyof typeof LOCALES;
  return (
    <ConfigProvider
      locale={LOCALES[language] ?? arabic}
      direction={language === "ar" ? "rtl" : "ltr"}
      componentSize="small"
      theme={{
        token: {
          borderRadius: 2,
          colorPrimary: "black",
        },
      }}
    >
      {properties.children}
    </ConfigProvider>
  );
}
