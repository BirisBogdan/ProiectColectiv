"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { pageGate } from "@/features/core/lib/consent";
import { useConsent } from "@/features/core/use-consent";
import { useSession } from "@/features/dorm/use-session";
import { useMessages } from "@/lib/i18n/use-locale";

/**
 * Every /dorm page needs a session. On the demo mocks the session lives in the browser, so
 * the check is here; with Supabase, proxy.ts (TODO-41) redirects before the page loads and
 * this stays only as a fallback for a session that expires while the page is open.
 * Someone who has not accepted the current privacy policy goes to /consent first (TODO-65).
 */
export default function DormLayout({ children }: { children: ReactNode }) {
  const t = useMessages();
  const session = useSession();
  const consent = useConsent(session?.email);
  const pathname = usePathname();
  const router = useRouter();
  const signedIn = session === undefined ? undefined : session !== null;

  useEffect(() => {
    const gate = pageGate(signedIn, consent, `${pathname}${window.location.search}`);
    if (!gate.show && gate.redirectTo) router.replace(gate.redirectTo);
  }, [signedIn, consent, pathname, router]);

  if (!pageGate(signedIn, consent, pathname).show) {
    return (
      <p aria-live="polite" className="note">
        {t.dorm.loading}
      </p>
    );
  }
  return children;
}
