"use client";

import { notFound, usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { RequestQueue } from "@/features/admin/components/RequestQueue";
import { useAdminFaculties } from "@/features/admin/use-admin-faculties";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { ROOM_REQUESTS_DEMO } from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

// The role is checked in the browser: the demo session lives there, and getMyRoles() of TODO-68
// is not on main yet. With TODO-68 the page also checks it on the server (a layout calling
// getMyRoles()) before sending anything. Either way the data comes only from
// admin_room_requests(), which returns nothing to a student (TODO-70).
export function AdminRequestsScreen() {
  const t = useMessages();
  const a = t.admin.requests;
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const faculties = useAdminFaculties();

  useEffect(() => {
    if (session === null) router.replace(loginPath(pathname));
  }, [session, pathname, router]);

  // A student (or anyone without the role) gets the same 404 as a page that does not exist.
  if (session && faculties?.length === 0) notFound();

  if (!session || !faculties) {
    return (
      <p role="status" className="note">
        {a.loading}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1>
        <p className="text-sm text-fg-muted">{a.intro(faculties.join(", "))}</p>
        {ROOM_REQUESTS_DEMO && <p className="note">{a.demo}</p>}
      </div>
      <RequestQueue />
    </div>
  );
}
