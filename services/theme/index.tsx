import { ConfigProvider } from "antd";
import { useEffect, useState, type PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";
import { journalTheme } from "./palette";

import arabic from "antd/lib/locale/ar_EG";
import english from "antd/lib/locale/en_US";
import french from "antd/lib/locale/fr_FR";

const LOCALES = { ar: arabic, fr: french, en: english };

// Light or dark follows the system (prefers-color-scheme); index.css reads the same query for body.
function useMode(): "light" | "dark" {
  const query = "(prefers-color-scheme: dark)";
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const listener = (event: MediaQueryListEvent) => setDark(event.matches);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, []);
  return dark ? "dark" : "light";
}

export default function ThemeProvider(properties: PropsWithChildren) {
  const { i18n } = useTranslation();
  const mode = useMode();
  const language = (i18n.resolvedLanguage ?? i18n.language) as keyof typeof LOCALES;
  return (
    <ConfigProvider
      locale={LOCALES[language] ?? arabic}
      direction={language === "ar" ? "rtl" : "ltr"}
      componentSize="small"
      theme={journalTheme(mode)}
    >
      {properties.children}
    </ConfigProvider>
  );
}
