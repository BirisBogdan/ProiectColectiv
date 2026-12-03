// Mock of features/dorm/queries/announcements.ts (TODO-48): the rules of post_announcement,
// delete_announcement and dorm_announcements, so the pages behave as they will on Supabase.

import { bucharestDate } from "../lib/time";
import { roomOf } from "./dorm";
import {
  isDemoDormAdmin,
  latency,
  newId,
  readSession,
  readState,
  writeState,
  type DemoAnnouncement,
} from "./store";
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_DURATIONS,
  type Announcement,
  type DeleteAnnouncementError,
  type NewAnnouncement,
  type PostAnnouncementError,
  type QueryResult,
} from "./types";

// Same limits as the announcements checks in TODO-48.
export const TITLE_MIN = 3;
export const TITLE_MAX = 100;
export const BODY_MAX = 1000;
/** "Cel mult 3 anunțuri de om pe zi": the last 24 hours, deleted ones included. */
export const MAX_ANNOUNCEMENTS_PER_DAY = 3;

const DAY_MS = 24 * 60 * 60_000;

/** Not deleted and not expired yet (expiry is exclusive, like the check-ins). */
export function isVisible(announcement: DemoAnnouncement, now: Date): boolean {
  return (
    announcement.deletedAt === null && new Date(announcement.expiresAt).getTime() > now.getTime()
  );
}

/** Official ones first, then the newest: the order of dorm_announcements(). */
export function sortAnnouncements<T extends { isOfficial: boolean; createdAt: string }>(
  announcements: T[],
): T[] {
  return [...announcements].sort(
    (a, b) => Number(b.isOfficial) - Number(a.isOfficial) || b.createdAt.localeCompare(a.createdAt),
  );
}

/** What the UI receives: the author by display name only, and whether this user may delete it. */
function toAnnouncement(row: DemoAnnouncement, email: string): Announcement {
  return {
    id: row.id,
    floor: row.floor,
    category: row.category,
    title: row.title,
    body: row.body,
    isOfficial: row.isOfficial,
    authorName: row.email.split("@")[0],
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    canDelete: row.email === email || isDemoDormAdmin(email),
  };
}

/**
 * The dorm's visible announcements, official first, then the newest; null when the user is not
 * a member. `floorOnly`: those for the user's floor plus those for the whole dorm (a water cut
 * for everyone concerns your floor too).
 */
export async function getDormAnnouncements(
  floorOnly: boolean,
  now = new Date(),
): Promise<Announcement[] | null> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return null;
  return sortAnnouncements(
    state.announcements
      .filter((row) => isVisible(row, now))
      .filter((row) => !floorOnly || row.floor === null || row.floor === room.floor)
      .map((row) => toAnnouncement(row, session.email)),
  );
}

/** How many visible announcements were posted today (Bucharest), for the card in DormHome. */
export async function countTodayAnnouncements(now = new Date()): Promise<number> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session || !roomOf(state, session.email)) return 0;
  const today = bucharestDate(now);
  return state.announcements.filter(
    (row) => isVisible(row, now) && bucharestDate(new Date(row.createdAt)) === today,
  ).length;
}

export async function postAnnouncement(
  input: NewAnnouncement,
  now = new Date(),
): Promise<QueryResult<Announcement, PostAnnouncementError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return { ok: false, error: "not_member" };

  const title = input.title.trim();
  const body = input.body.trim();
  if (
    !ANNOUNCEMENT_CATEGORIES.includes(input.category) ||
    !ANNOUNCEMENT_DURATIONS.includes(input.durationDays) ||
    title.length < TITLE_MIN ||
    title.length > TITLE_MAX ||
    body.length > BODY_MAX
  ) {
    return { ok: false, error: "invalid" };
  }
  if (input.isOfficial && !isDemoDormAdmin(session.email)) {
    return { ok: false, error: "not_dorm_admin" };
  }
  const lastDay = state.announcements.filter(
    (row) =>
      row.email === session.email && now.getTime() - new Date(row.createdAt).getTime() < DAY_MS,
  );
  if (lastDay.length >= MAX_ANNOUNCEMENTS_PER_DAY) {
    return { ok: false, error: "too_many_announcements" };
  }

  const row: DemoAnnouncement = {
    id: newId("announcement"),
    email: session.email,
    // Only the author's own floor or the whole dorm: never someone else's floor.
    floor: input.wholeDorm ? null : room.floor,
    category: input.category,
    title,
    body,
    isOfficial: input.isOfficial,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + input.durationDays * DAY_MS).toISOString(),
    deletedAt: null,
  };
  writeState({ ...state, announcements: [...state.announcements, row] });
  return { ok: true, data: toAnnouncement(row, session.email) };
}

/** Soft delete, by the author or the dorm_admin. */
export async function deleteAnnouncement(
  id: string,
  now = new Date(),
): Promise<QueryResult<null, DeleteAnnouncementError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const row = state.announcements.find((candidate) => candidate.id === id);
  if (!session || !roomOf(state, session.email) || !row || row.deletedAt !== null) {
    return { ok: false, error: "not_found" };
  }
  if (row.email !== session.email && !isDemoDormAdmin(session.email)) {
    return { ok: false, error: "not_allowed" };
  }
  writeState({
    ...state,
    announcements: state.announcements.map((candidate) =>
      candidate === row ? { ...candidate, deletedAt: now.toISOString() } : candidate,
    ),
  });
  return { ok: true, data: null };
}
