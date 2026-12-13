"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getConsentStatus } from "@/features/core/backend";
import { ConsentForm } from "@/features/core/components/ConsentForm";
import { afterConsentPath, consentPath } from "@/features/core/lib/consent";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { useMessages } from "@/lib/i18n/use-locale";

/** /consent?next=...: shown after sign-in until the current policy is accepted (TODO-65). */
export function ConsentScreen() {
  const t = useMessages();
  const router = useRouter();
  const next = afterConsentPath(useSearchParams().get("next"));
  const session = useSession();
  const email = session?.email;
  const [version, setVersion] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const toLogin = useCallback(() => router.replace(loginPath(consentPath(next))), [next, router]);

  useEffect(() => {
    if (session === null) toLogin();
  }, [session, toLogin]);

  useEffect(() => {
    if (!email) return;
    let disposed = false;
    getConsentStatus()
      .then((status) => {
        if (disposed) return;
        setFailed(false);
        if (!status) toLogin();
        else if (status.accepted) router.replace(next);
        else setVersion(status.currentVersion);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [email, attempt, next, router, toLogin]);

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t.core.consent.title}</h1>
        <p className="text-sm text-fg-muted">{t.core.consent.intro}</p>
      </div>
      {failed && !version && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.core.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {t.core.retry}
          </button>
        </div>
      )}
      {!failed && !version && (
        <p aria-live="polite" className="note">
          {t.core.loading}
        </p>
      )}
      {version && session && (
        <ConsentForm
          version={version}
          onAccepted={() => router.replace(next)}
          onVersionChanged={reload}
          onSignedOut={toLogin}
        />
      )}
    </div>
  );
}
