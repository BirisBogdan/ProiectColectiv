import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import { bucharestDate } from "../lib/time";
import type {
  Announcement,
  AnnouncementCategory,
  DeleteAnnouncementError,
  NewAnnouncement,
  PostAnnouncementError,
  QueryResult,
} from "../types";
import { dormError, knownOrThrow } from "./errors";

// TODO-48: floor and dorm announcements. Who may post what, the 3-a-day limit and the order
// live in the database (migration announcements); these wrappers only type the results.
// Same names and results as ../mock/announcements.ts.

type AnnouncementRow = {
  id: string;
  floor: number | null;
  category: string;
  title: string;
  body: string;
  is_official: boolean;
  author_name: string;
  created_at: string;
  expires_at: string;
  can_delete: boolean;
};

function toAnnouncement(row: AnnouncementRow): Announcement {
  return {
    id: row.id,
    floor: row.floor ?? null,
    category: row.category as AnnouncementCategory,
    title: row.title,
    body: row.body,
    isOfficial: row.is_official,
    authorName: row.author_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    canDelete: row.can_delete,
  };
}

/**
 * The dorm's visible announcements, official first, then the newest; null when the user is not
 * a member. `floorOnly`: those for the user's floor plus those for the whole dorm.
 */
export async function getDormAnnouncements(
  floorOnly: boolean,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<Announcement[] | null> {
  const { data, error } = await supabase.rpc("dorm_announcements", { p_floor_only: floorOnly });
  if (error) {
    knownOrThrow(error, ["not_member"] as const, "getDormAnnouncements");
    return null;
  }
  return (data ?? []).map(toAnnouncement);
}

/** How many visible announcements were posted today (Bucharest), for the card in DormHome. */
export async function countTodayAnnouncements(
  now = new Date(),
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<number> {
  const announcements = await getDormAnnouncements(false, supabase);
  if (!announcements) return 0;
  const today = bucharestDate(now);
  return announcements.filter((a) => bucharestDate(new Date(a.createdAt)) === today).length;
}

export async function postAnnouncement(
  input: NewAnnouncement,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<Announcement, PostAnnouncementError>> {
  const { data, error } = await supabase.rpc("post_announcement", {
    p_category: input.category,
    p_title: input.title,
    p_body: input.body,
    p_whole_dorm: input.wholeDorm,
    p_duration_days: input.durationDays,
    p_is_official: input.isOfficial,
  });
  if (error) {
    return {
      ok: false,
      error: dormError(error, [
        "not_member",
        "invalid",
        "not_dorm_admin",
        "too_many_announcements",
      ] as const),
    };
  }
  const row = data?.[0];
  if (!row) return { ok: false, error: "failed" };
  return { ok: true, data: toAnnouncement(row) };
}

/** Hides an announcement: its author or the dorm_admin. */
export async function deleteAnnouncement(
  id: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, DeleteAnnouncementError>> {
  const { error } = await supabase.rpc("delete_announcement", { p_id: id });
  if (error) return { ok: false, error: dormError(error, ["not_found", "not_allowed"] as const) };
  return { ok: true, data: null };
}
