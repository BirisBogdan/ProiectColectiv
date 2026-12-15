"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/features/dorm/use-session";
import { getMyAdminFaculties } from "@/features/rooms/request-source";

/**
 * The faculties the signed-in user is admin of (TODO-68's my_admin_faculties()): [] when signed
 * out or a student, undefined while it is not known yet. Only for showing the page and the
 * header link; the rule is in the database functions of TODO-70.
 */
export function useAdminFaculties(): string[] | undefined {
  const session = useSession();
  const email = session?.email;
  const [known, setKnown] = useState<{ email: string; faculties: string[] } | null>(null);

  useEffect(() => {
    if (!email) return;
    let live = true;
    void getMyAdminFaculties().then((faculties) => {
      if (live) setKnown({ email, faculties });
    });
    return () => {
      live = false;
    };
  }, [email]);

  if (session === undefined) return undefined;
  if (session === null) return [];
  return known?.email === session.email ? known.faculties : undefined;
}
