"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { useMessages } from "@/lib/i18n/use-locale";

/**
 * Every /dorm page needs a session. On the demo mocks the session lives in the browser, so
 * the check is here; with Supabase, proxy.ts (TODO-41) redirects before the page loads and
 * this stays only as a fallback for a session that expires while the page is open.
 */
export default function DormLayout({ children }: { children: ReactNode }) {
  const t = useMessages();
  const session = useSession();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (session === null) router.replace(loginPath(`${pathname}${window.location.search}`));
  }, [session, pathname, router]);

  if (!session) {
    return (
      <p aria-live="polite" className="note">
        {t.dorm.loading}
      </p>
    );
  }
  return children;
}
