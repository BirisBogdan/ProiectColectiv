// When an email is NOT sent (TODO-47). A pure function, tested without a database.

// If an email for the same category and the same place already went out in this time, a new
// report does not send another one, so a broken pipe reported by ten students is one email.
export const ANTI_SPAM_WINDOW_MS = 2 * 60 * 60 * 1000;

export interface ReportPlace {
  category: string;
  dorm_room_id: string | null;
  location: string | null;
}

export interface EmailedReport extends ReportPlace {
  emailed_at: string; // ISO 8601
}

function normalize(location: string | null): string {
  return (location ?? "").trim().toLowerCase();
}

/** The same place: the same room, or, for common spaces, the same location text. */
export function samePlace(a: ReportPlace, b: ReportPlace): boolean {
  if (a.dorm_room_id || b.dorm_room_id) return a.dorm_room_id === b.dorm_room_id;
  return normalize(a.location) === normalize(b.location);
}

/** True when an email for the same category and place went out in the last 2 hours. */
export function isDuplicateOfRecent(report: ReportPlace, emailed: EmailedReport[], now: Date): boolean {
  const since = now.getTime() - ANTI_SPAM_WINDOW_MS;
  return emailed.some(
    (other) =>
      other.category === report.category &&
      samePlace(other, report) &&
      new Date(other.emailed_at).getTime() > since, // exclusive: exactly 2 hours ago no longer counts
  );
}
