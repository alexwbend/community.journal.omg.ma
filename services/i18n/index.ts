import i18next from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import ar from "./locales/ar.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";

export const LANGUAGES = ["ar", "fr", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

// Written by the switcher only: a language detected from the browser is not saved.
export const STORAGE_KEY = "language";

// Language of the texts for Intl (dates, numbers).
const LOCALES: Record<Language, string> = { ar: "ar-MA", fr: "fr-MA", en: "en" };

export function isLanguage(value: string | undefined): value is Language {
  return LANGUAGES.includes(value as Language);
}

export function direction(language: string): "rtl" | "ltr" {
  return language === "ar" ? "rtl" : "ltr";
}

export function locale(language: string): string {
  const base = language.split("-")[0];
  return isLanguage(base) ? LOCALES[base] : LOCALES.ar;
}

// <html lang dir> follows the current language.
function apply(language: string) {
  const base = language.split("-")[0] ?? "ar";
  document.documentElement.lang = base;
  document.documentElement.dir = direction(base);
}

// Last resort of the detection, after the saved choice and the browser's languages: Arabic.
const detector = new LanguageDetector();
detector.addDetector({ name: "default", lookup: () => "ar" });

i18next
  .use(detector)
  .use(initReactI18next)
  .init({
    resources: {
      ar: { translation: ar },
      fr: { translation: fr },
      en: { translation: en },
    },
    supportedLngs: LANGUAGES as unknown as string[],
    nonExplicitSupportedLngs: true, // fr-MA, en-GB, ar-EG... resolve to fr, en, ar
    load: "languageOnly",
    fallbackLng: "fr", // a key missing from a language is shown in French
    detection: {
      order: ["localStorage", "navigator", "default"],
      lookupLocalStorage: STORAGE_KEY,
      caches: [],
    },
    interpolation: { escapeValue: false },
  });

apply(i18next.resolvedLanguage ?? i18next.language);
i18next.on("languageChanged", (language) => apply(i18next.resolvedLanguage ?? language));

// Switches the language and remembers the choice.
export function changeLanguage(language: Language) {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // storage unavailable: the choice lasts until the page is closed
  }
  return i18next.changeLanguage(language);
}

export default i18next;
