"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isStudentEmail } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { unseenCount } from "@/features/rooms/components/MyRoomRequests";
import { getMyRoomRequests } from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

/** "Cererile mele" fires this after markMyRoomRequestsSeen(), so the badge clears at once. */
export const REQUESTS_SEEN_EVENT = "ubb:room-requests-seen";
/** Like the room list: a decision shows up within a minute without a reload. */
const REFRESH_MS = 60_000;

/**
 * The "Cererile mele" link in the header, for a signed-in student, with a dot counting the
 * requests the faculty admin decided since the student last opened the page.
 */
export function RequestsBadge({ className, active }: { className: string; active: boolean }) {
  const t = useMessages();
  const session = useSession();
  const student = Boolean(session && isStudentEmail(session.email));
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!student) return;
    let disposed = false;
    const refresh = () =>
      void getMyRoomRequests()
        .then((requests) => !disposed && setCount(unseenCount(requests)))
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener(REQUESTS_SEEN_EVENT, refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener(REQUESTS_SEEN_EVENT, refresh);
    };
  }, [student]);

  if (!student) return null;
  const shown = count > 0 ? count : 0;

  return (
    <Link
      href="/rooms/requests"
      aria-current={active ? "page" : undefined}
      className={`${className} relative gap-1.5 ${
        active ? "border-fg text-fg" : "border-transparent text-fg-muted hover:text-fg"
      }`}
    >
      {/* An icon on phones: the words do not fit next to the other links. */}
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
        <rect x="4" y="3" width="12" height="14.5" rx="2" />
        <path d="M7.5 7.5h5M7.5 10.5h5M7.5 13.5h3" />
      </svg>
      <span className="sr-only sm:not-sr-only">{t.nav.myRequests}</span>
      {shown > 0 && (
        <span
          role="status"
          aria-label={t.rooms.myRequests.unseen(shown)}
          className="absolute top-2 -right-2 grid min-w-5 place-items-center rounded-full bg-busy px-1 text-[11px] leading-5 font-bold text-white sm:static sm:min-w-5"
        >
          {shown}
        </span>
      )}
    </Link>
  );
}
