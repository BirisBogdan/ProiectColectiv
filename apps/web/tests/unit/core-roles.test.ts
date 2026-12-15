import { describe, expect, it } from "vitest";
import { getMyRoles } from "@/features/core/queries/roles";
import { isStaffEmail, isStudentEmail } from "@/features/dorm/lib/auth";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-68: unit tests for getMyRoles (against a fake Supabase client) and isStaffEmail.
// Database-level allowlist enforcement and RLS are covered by supabase/tests/faculty_admins.test.sql.

type RoleRow = { role: string; faculty_id: string | null; dorm_id: string | null };

function fakeClient(
  answer: { data: RoleRow[] | null; error: { message: string } | null },
  sub: string | null = "user-1",
): { client: SessionBrowserSupabase; calls: string[] } {
  const calls: string[] = [];
  const client = {
    auth: { getClaims: async () => ({ data: sub ? { claims: { sub } } : null, error: null }) },
    from: (table: string) => ({
      select: async (columns: string) => {
        calls.push(`from ${table} select ${columns}`);
        return answer;
      },
    }),
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

describe("getMyRoles", () => {
  it("returns sorted facultyAdminOf and dormAdminOf arrays", async () => {
    const { client, calls } = fakeClient({
      data: [
        { role: "faculty_admin", faculty_id: "FSEGA", dorm_id: null },
        { role: "faculty_admin", faculty_id: "FMI", dorm_id: null },
        { role: "dorm_admin", faculty_id: null, dorm_id: "dorm-2" },
        { role: "dorm_admin", faculty_id: null, dorm_id: "dorm-1" },
        { role: "admin", faculty_id: null, dorm_id: null },
      ],
      error: null,
    });

    expect(await getMyRoles(client)).toEqual({
      facultyAdminOf: ["FMI", "FSEGA"],
      dormAdminOf: ["dorm-1", "dorm-2"],
    });
    expect(calls).toEqual(["from user_roles select role, faculty_id, dorm_id"]);
  });

  it("returns empty arrays without querying when nobody is signed in", async () => {
    const { client, calls } = fakeClient({ data: [], error: null }, null);
    expect(await getMyRoles(client)).toEqual({ facultyAdminOf: [], dormAdminOf: [] });
    expect(calls).toEqual([]);
  });

  it("throws when the database query fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "boom" } });
    await expect(getMyRoles(client)).rejects.toThrow("getMyRoles: boom");
  });

  it("deduplicates repeated roles, ignores null scopes, and handles null data", async () => {
    const { client: dupClient } = fakeClient({
      data: [
        { role: "faculty_admin", faculty_id: "FMI", dorm_id: null },
        { role: "faculty_admin", faculty_id: "FMI", dorm_id: null },
        { role: "faculty_admin", faculty_id: null, dorm_id: null },
        { role: "dorm_admin", faculty_id: null, dorm_id: null },
      ],
      error: null,
    });
    expect(await getMyRoles(dupClient)).toEqual({
      facultyAdminOf: ["FMI"],
      dormAdminOf: [],
    });

    const { client: nullClient } = fakeClient({ data: null, error: null });
    expect(await getMyRoles(nullClient)).toEqual({
      facultyAdminOf: [],
      dormAdminOf: [],
    });
  });
});

describe("isStaffEmail", () => {
  it("accepts exact @ubbcluj.ro addresses regardless of case and surrounding spaces", () => {
    expect(isStaffEmail("secretariat.demo@ubbcluj.ro")).toBe(true);
    expect(isStaffEmail("  SECRETARIAT@UBBCLUJ.RO ")).toBe(true);
  });

  it("refuses student addresses, spoofs and malformed emails", () => {
    expect(isStaffEmail("ion@stud.ubbcluj.ro")).toBe(false);
    expect(isStaffEmail("ION@STUD.UBBCLUJ.RO")).toBe(false);
    expect(isStaffEmail("x@ubbcluj.ro.evil.com")).toBe(false);
    expect(isStaffEmail("x@ubbcluj.ro.")).toBe(false);
    expect(isStaffEmail("x@evilubbcluj.ro")).toBe(false);
    expect(isStaffEmail("@ubbcluj.ro")).toBe(false);
    expect(isStaffEmail("a@b@ubbcluj.ro")).toBe(false);
    expect(isStaffEmail("a b@ubbcluj.ro")).toBe(false);
    expect(isStaffEmail("   ")).toBe(false);
    expect(isStaffEmail("")).toBe(false);
  });

  it("leaves isStudentEmail unchanged", () => {
    expect(isStudentEmail("ion@stud.ubbcluj.ro")).toBe(true);
    expect(isStudentEmail("secretariat@ubbcluj.ro")).toBe(false);
  });
});
