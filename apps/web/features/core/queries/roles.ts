import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-68: reads the signed-in user's administrative roles from public.user_roles (RLS lets each
// user see only their own rows; roles are never read from client-editable user_metadata).

export interface MyRoles {
  /** Faculty ids where the signed-in user holds the `faculty_admin` role (e.g. ["FMI"]). */
  facultyAdminOf: string[];
  /** Dorm ids where the signed-in user holds the `dorm_admin` role. */
  dormAdminOf: string[];
}

/**
 * The signed-in user's admin roles; empty arrays when nobody is signed in.
 * Throws if the database query fails, like the other core queries.
 */
export async function getMyRoles(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<MyRoles> {
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims.sub) {
    return { facultyAdminOf: [], dormAdminOf: [] };
  }

  const { data, error } = await supabase
    .from("user_roles")
    .select("role, faculty_id, dorm_id");
  if (error) throw new Error(`getMyRoles: ${error.message}`);

  const facultySet = new Set<string>();
  const dormSet = new Set<string>();

  for (const row of data ?? []) {
    if (row.role === "faculty_admin" && row.faculty_id) {
      facultySet.add(row.faculty_id);
    } else if (row.role === "dorm_admin" && row.dorm_id) {
      dormSet.add(row.dorm_id);
    }
  }

  return {
    facultyAdminOf: Array.from(facultySet).sort(),
    dormAdminOf: Array.from(dormSet).sort(),
  };
}
