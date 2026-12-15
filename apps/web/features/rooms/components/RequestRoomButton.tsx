"use client";

import Link from "next/link";
import { isStudentEmail, loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { useMessages } from "@/lib/i18n/use-locale";

/**
 * Where "Cere sala" leads, or null when it is not shown: while the session is not known yet,
 * and for an account without a student address (a faculty_admin answers requests, TODO-68;
 * until getMyRoles() exists the address is the only sign). Signed out: to /login, then back.
 */
export function requestRoomHref(
  roomId: string,
  session: ReturnType<typeof useSession>,
): string | null {
  const page = `/rooms/${encodeURIComponent(roomId)}/request`;
  if (session === undefined) return null;
  if (session === null) return loginPath(page);
  return isStudentEmail(session.email) ? page : null;
}

/** TODO-73: "Cere sala" on /rooms/[id]. A request, not a booking (the form says so). */
export function RequestRoomButton({ roomId }: { roomId: string }) {
  const t = useMessages();
  const href = requestRoomHref(roomId, useSession());
  if (!href) return null;
  return (
    <Link href={href} className="btn-secondary inline-flex min-h-11 items-center">
      {t.rooms.request.open}
    </Link>
  );
}
