"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getConsentStatus } from "@/features/core/backend";
import { ACCOUNT_DELETED_PATH } from "@/features/core/components/AccountDeletedNotice";
import { DeleteAccount } from "@/features/core/components/DeleteAccount";
import { consentPath } from "@/features/core/lib/consent";
import type { ConsentStatus } from "@/features/core/queries/consents";
import { loginPath } from "@/features/dorm/lib/auth";
import { formatDateTime } from "@/features/dorm/lib/time";
import { useSession } from "@/features/dorm/use-session";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

const PATH = "/settings/account";

/**
 * "Contul meu" (TODO-65). Needs a session but not the consent: someone who does not accept the
 * policy must still be able to delete their account.
 */
export function AccountScreen() {
  const t = useMessages();
  const a = t.core.account;
  const locale = useLocale();
  const router = useRouter();
  const session = useSession();
  const email = session?.email;
  const [status, setStatus] = useState<ConsentStatus | "failed" | null>(null);
  // While the account is being deleted the session goes away on purpose: keep the page, and
  // go to the start page instead of /login.
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (session === null && !deleting) router.replace(loginPath(PATH));
  }, [session, deleting, router]);

  useEffect(() => {
    if (!email) return;
    let disposed = false;
    getConsentStatus()
      .then((value) => !disposed && setStatus(value))
      .catch(() => !disposed && setStatus("failed"));
    return () => {
      disposed = true;
    };
  }, [email]);

  if (!session && !deleting) {
    return (
      <p aria-live="polite" className="note">
        {t.core.loading}
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1>
      <dl className="panel divide-y divide-line text-sm">
        <div className="space-y-1 px-4 py-3">
          <dt className="field-label">{a.email}</dt>
          <dd className="break-all">{email ?? "…"}</dd>
        </div>
        <div className="space-y-1 px-4 py-3">
          <dt className="field-label">{a.policy}</dt>
          <dd className="space-y-2">
            <p>
              {status === null && t.core.loading}
              {status === "failed" && a.statusFailed}
              {status &&
                status !== "failed" &&
                (status.acceptedAt
                  ? a.acceptedOn(status.currentVersion, formatDateTime(status.acceptedAt, locale))
                  : a.notAccepted(status.currentVersion))}
            </p>
            <p className="flex flex-wrap gap-x-5 gap-y-2">
              {status && status !== "failed" && !status.accepted && (
                <Link href={consentPath(PATH)} className="link">
                  {a.acceptNow}
                </Link>
              )}
              <Link href="/privacy" className="link">
                {t.core.policyLink}
              </Link>
            </p>
          </dd>
        </div>
      </dl>
      <DeleteAccount
        onDeleting={setDeleting}
        onDeleted={() => router.replace(ACCOUNT_DELETED_PATH)}
      />
    </div>
  );
}
