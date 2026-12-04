import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type { DormCampus, MyDorm } from "../types";

// TODO-42: the dorm core, read as the signed-in user. RLS decides what comes back:
// dorm_members only shows the user's own row, dorm_rooms only the rooms of their dorm, and
// roommates come from my_roommates(), by display name only.

/**
 * The signed-in user's dorm, room and roommates, or null when they are not signed in or not
 * a member of any dorm. Same signature as the mock in ../mock/dorm.ts. Throws when Supabase
 * answers with an error, so the page shows its error state instead of "not a member".
 */
export async function getMyDorm(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<MyDorm | null> {
  const { data: membership, error } = await supabase
    .from("dorm_members")
    .select("dorm_rooms(id, number, floor, capacity, dorms(id, slug, name, campus))")
    .is("left_at", null)
    .maybeSingle();
  if (error) throw new Error(`getMyDorm: ${error.message}`);

  const room = membership?.dorm_rooms;
  const dorm = room?.dorms;
  if (!room || !dorm) return null;

  const [roommates, admin] = await Promise.all([
    supabase.rpc("my_roommates"),
    supabase.rpc("is_dorm_admin", { p_dorm_id: dorm.id }),
  ]);
  if (roommates.error) throw new Error(`getMyDorm: ${roommates.error.message}`);
  if (admin.error) throw new Error(`getMyDorm: ${admin.error.message}`);

  return {
    dorm: { id: dorm.id, slug: dorm.slug, name: dorm.name, campus: dorm.campus as DormCampus },
    room: { id: room.id, number: room.number, floor: room.floor, capacity: room.capacity },
    roommates: (roommates.data ?? []).map((r) => ({ displayName: r.display_name })),
    isDormAdmin: admin.data === true,
  };
}
