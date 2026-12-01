import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { locale } from ".";

// Dates and numbers in the current language. Dates of the gazette are days, read in UTC.
export function useFormat() {
  const { i18n } = useTranslation();
  const tag = locale(i18n.resolvedLanguage ?? i18n.language);
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone: "UTC" });
    const moment = new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" });
    const number = new Intl.NumberFormat(tag);
    return {
      day: (value: string | number | Date) => day.format(new Date(value)),
      moment: (value: string | number | Date) => moment.format(new Date(value)),
      number: (value: number) => number.format(value),
    };
  }, [tag]);
}
