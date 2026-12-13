"use client";

import { useLocale, useMessages } from "@/lib/i18n/use-locale";

/** For English readers: the policy text exists only in Romanian. */
export function PolicyLanguageNote() {
  const t = useMessages();
  return useLocale() === "en" ? <p className="note">{t.core.privacyRomanianOnly}</p> : null;
}
