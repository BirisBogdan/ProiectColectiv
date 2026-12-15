"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { useAdminFaculties } from "@/features/admin/use-admin-faculties";
import { signOut } from "@/features/dorm/backend";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { RequestsBadge } from "@/features/rooms/components/RequestsBadge";
import { useMessages } from "@/lib/i18n/use-locale";

// Header and content share one width: edge padding grows with the screen, and the content
// stops growing at 1800px so lines stay readable on very wide monitors.
const PAGE_WIDTH = "mx-auto max-w-[1800px] px-4 sm:px-6 lg:px-8 2xl:px-12";

const NAV_CLASS =
  "-mb-px flex h-14 items-center border-b-2 px-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const t = useMessages();
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  const adminOf = useAdminFaculties();
  // /rooms/plan and /rooms/requests are their own tabs; every other /rooms page is "Săli".
  const onPlan = pathname.startsWith("/rooms/plan");
  const onRequests = pathname.startsWith("/rooms/requests");
  const links: { href: string; label: string; iconOnPhone?: boolean; active: boolean }[] = [
    {
      href: "/rooms",
      label: t.nav.rooms,
      active: pathname.startsWith("/rooms") && !onPlan && !onRequests,
    },
    { href: "/rooms/plan", label: t.nav.plan, active: onPlan },
    { href: "/dorm", label: t.nav.dorm, active: pathname.startsWith("/dorm") },
    // TODO-75: only for a faculty_admin.
    ...(adminOf?.length
      ? [
          {
            href: "/admin/requests",
            label: t.nav.admin,
            iconOnPhone: true,
            active: pathname.startsWith("/admin"),
          },
        ]
      : []),
  ];

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-canvas/95 backdrop-blur">
        {/* Tighter gaps on phones: at 360px every item has to fit on one line, also in the
            wider fallback font CI renders with (Inter is not installed there). */}
        <div className={`flex h-14 items-center justify-between gap-2 sm:gap-4 ${PAGE_WIDTH}`}>
          <Link href="/" className="flex items-center gap-2.5 rounded-sm text-sm font-semibold">
            <span
              aria-hidden
              className="grid size-6 place-items-center rounded-md bg-fg text-[11px] font-bold text-canvas"
            >
              U
            </span>
            <span className="hidden sm:inline">StudyRoom Finder</span>
          </Link>
          <nav className="flex items-center gap-0.5 sm:gap-5">
            {links.map(({ href, label, iconOnPhone, active }) => (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`${NAV_CLASS} ${
                  active ? "border-fg text-fg" : "border-transparent text-fg-muted hover:text-fg"
                }`}
              >
                {iconOnPhone ? (
                  <>
                    {/* An icon on phones: the word does not fit next to the other links. */}
                    <svg
                      aria-hidden
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="size-5 sm:hidden"
                    >
                      <path d="M10 2.75 16 5v4.5c0 3.9-2.5 6.6-6 7.75-3.5-1.15-6-3.85-6-7.75V5l6-2.25Z" />
                      <path d="m7.25 10 2 2 3.5-3.75" />
                    </svg>
                    <span className="sr-only sm:not-sr-only">{label}</span>
                  </>
                ) : (
                  label
                )}
              </Link>
            ))}
            <RequestsBadge className={NAV_CLASS} active={onRequests} />
            {/* Nothing until the session is known, so a signed-in user never sees "Intră". */}
            {session === null && (
              <Link
                href={loginPath(pathname)}
                className="link text-xs whitespace-nowrap sm:text-sm"
              >
                {t.nav.signIn}
              </Link>
            )}
            {session && (
              <Link
                href="/settings/account"
                aria-label={t.core.account.link}
                aria-current={pathname.startsWith("/settings/account") ? "page" : undefined}
                className="link flex min-h-11 items-center px-1 text-sm whitespace-nowrap sm:px-0"
              >
                {/* Icons on phones: the two texts do not fit next to the other links. */}
                <svg
                  aria-hidden
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  className="size-5 sm:hidden"
                >
                  <circle cx="10" cy="6.5" r="3.25" />
                  <path d="M3.5 17c.6-3.4 3.2-5.25 6.5-5.25s5.9 1.85 6.5 5.25" />
                </svg>
                <span className="hidden sm:inline">{t.core.account.link}</span>
              </Link>
            )}
            {session && (
              <button
                type="button"
                onClick={() => {
                  void signOut().then(() => router.push("/"));
                }}
                aria-label={t.nav.signOut}
                className="link flex min-h-11 items-center px-1 text-sm whitespace-nowrap sm:px-0"
              >
                <svg
                  aria-hidden
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-5 sm:hidden"
                >
                  <path d="M8 3.5H4.5v13H8M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
                </svg>
                <span className="hidden sm:inline">{t.nav.signOut}</span>
              </button>
            )}
            <LanguageSwitcher />
          </nav>
        </div>
      </header>
      <main className={`w-full flex-1 py-6 lg:py-8 ${PAGE_WIDTH}`}>{children}</main>
    </>
  );
}
