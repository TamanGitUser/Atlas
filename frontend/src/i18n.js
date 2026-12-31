import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { defaultNS, resources } from "./locales/resources";

function syncDocumentLanguage(language = i18next.resolvedLanguage || i18next.language || "en") {
  const normalized = String(language).replaceAll("_", "-").toLowerCase();
  const [languageCode, scriptCode] = normalized.split("-");
  const isRtl =
    [
      "ar", "ckb", "dv", "fa", "he", "ks", "mzn", "nqo",
      "ps", "sd", "syr", "ug", "ur", "yi",
    ].includes(languageCode) ||
    scriptCode === "arab" ||
    scriptCode === "hebr";

  document.documentElement.lang = normalized;
  document.documentElement.dir = isRtl ? "rtl" : "ltr";
}

i18next
  // https://github.com/i18next/i18next-browser-languageDetector/blob/9efebe6ca0271c3797bc09b84babf1ba2d9b4dbb/src/index.js#L11
  .use(initReactI18next) // Initialize i18n for React
  .use(LanguageDetector)
  .init({
    fallbackLng: "en",
    debug: import.meta.env.DEV,
    defaultNS,
    resources,
    lowerCaseLng: true,
    interpolation: {
      escapeValue: false,
    },
  })
  .then(() => syncDocumentLanguage());

i18next.on("languageChanged", syncDocumentLanguage);

export default i18next;
