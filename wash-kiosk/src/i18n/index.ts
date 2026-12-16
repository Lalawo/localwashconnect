import { useCallback } from "react";
import { useKioskStore, type Language } from "@/store/kiosk.store";
import { vi, type MessageKey } from "./vi";
import { en } from "./en";

const dict: Record<Language, Record<MessageKey, string>> = { vi, en };

export function translate(lang: Language, key: MessageKey, vars?: Record<string, string | number>): string {
  let s = dict[lang][key] ?? vi[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace("{" + k + "}", String(v));
  return s;
}

/** t("key", {n: 3}) theo ngôn ngữ đang chọn; pick(vi, en) cho dữ liệu từ platform có hai ngôn ngữ. */
export function useT() {
  const lang = useKioskStore((s) => s.language);
  const t = useCallback((key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const pick = useCallback((viText: string, enText?: string) => (lang === "en" && enText ? enText : viText), [lang]);
  return { t, pick, lang };
}

export type { MessageKey };
