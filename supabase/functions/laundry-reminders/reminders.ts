// TODO-57: which laundry bookings get a reminder now, and the text of the email.
// Pure functions, no database and no network, so Deno tests cover them.

/** A reminder goes out when the slot starts within this time. */
export const REMINDER_WINDOW_MS = 30 * 60 * 1000;

export interface ReminderCandidate {
  id: string;
  status: string;
  remind: boolean;
  reminder_sent_at: string | null;
  starts_at: string;
}

/**
 * The bookings that need a reminder at `now`: active, the student wants it, none sent yet and the
 * slot starts in the future, at most 30 minutes from now (start exactly at +30 minutes counts).
 * Ordered by start time.
 */
export function selectDueBookings<T extends ReminderCandidate>(bookings: T[], now: Date): T[] {
  const limit = now.getTime() + REMINDER_WINDOW_MS;
  return bookings
    .filter((b) => {
      const start = new Date(b.starts_at).getTime();
      return (
        b.status === "active" &&
        b.remind === true &&
        b.reminder_sent_at === null &&
        start > now.getTime() &&
        start <= limit
      );
    })
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
}

export interface ReminderForEmail {
  to: string;
  displayName: string;
  machineLabel: string;
  startsAt: string;
  now: Date;
}

/** "18:00" in Romanian time, whatever the server's zone is. */
export function bucharestTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")}`;
}

/** Whole minutes until the slot, at least 1. */
export function minutesUntil(iso: string, now: Date): number {
  return Math.max(1, Math.round((new Date(iso).getTime() - now.getTime()) / 60000));
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildReminderEmail(r: ReminderForEmail): { to: string; subject: string; text: string; html: string } {
  const time = bucharestTime(r.startsAt);
  const minutes = minutesUntil(r.startsAt, r.now);
  const when = `peste ${minutes} ${minutes === 1 ? "minut" : "minute"}`;
  const line = `Ai ${r.machineLabel} la ${time}, ${when}.`;
  const footer = "Nu mai vrei emailuri de acest fel? Debifează reminderul din „Rezervările mele” din aplicație.";

  const subject = `Spălătoria la ${time}: ${r.machineLabel}`;
  const text = `Salut, ${r.displayName}!\n\n${line}\n\n${footer}\n`;
  const html =
    `<p>Salut, ${escapeHtml(r.displayName)}!</p>` +
    `<p>Ai <strong>${escapeHtml(r.machineLabel)}</strong> la <strong>${time}</strong>, ${when}.</p>` +
    `<p style="color:#666;font-size:13px">${footer}</p>`;
  return { to: r.to, subject, text, html };
}
