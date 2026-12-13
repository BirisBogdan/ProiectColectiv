"use client";

import { useSearchParams } from "next/navigation";
import { useMessages } from "@/lib/i18n/use-locale";

/** Where DeleteAccount sends people after a successful deletion. */
export const ACCOUNT_DELETED_PATH = "/?account=deleted";

/** "Contul tău a fost șters." on the start page. */
export function AccountDeletedNotice() {
  const t = useMessages();
  if (useSearchParams().get("account") !== "deleted") return null;
  return (
    <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
      {t.core.account.deleted}
    </p>
  );
}
