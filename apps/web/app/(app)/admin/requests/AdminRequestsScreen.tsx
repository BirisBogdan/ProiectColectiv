"use client";

import { notFound, usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { RequestQueue } from "@/features/admin/components/RequestQueue";
import { useAdminFaculties } from "@/features/admin/use-admin-faculties";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { ROOM_REQUESTS_DEMO } from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

// The role is checked in the browser, with getMyRoles() of TODO-68 on Supabase (the demo
// session of the tests lives there too). The data comes only from admin_room_requests(), which
// refuses anyone who is not faculty_admin (TODO-70), so the check here only picks the 404.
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
