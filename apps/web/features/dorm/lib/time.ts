// Dates and times for Module C, always in Romania's time zone (CLAUDE.md §5): the backend
// stores timestamptz, the UI shows Bucharest wall-clock time whatever the phone's zone is.

export const TZ = "Europe/Bucharest";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;

function parts(instant: Date) {
  const values = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (type: string) => values.find((part) => part.type === type)!.value;
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

/** The calendar day in Bucharest, as "YYYY-MM-DD". */
export function bucharestDate(instant: Date): string {
  const { year, month, day } = parts(instant);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The wall-clock time in Bucharest, as "HH:MM". */
export function bucharestTime(instant: Date | string): string {
  const { hour, minute } = parts(typeof instant === "string" ? new Date(instant) : instant);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Offset of Bucharest from UTC at that instant, in minutes (120 in winter, 180 in summer). */
function offsetMinutes(instant: Date): number {
  const { year, month, day, hour, minute } = parts(instant);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  return Math.round((asUtc - Math.floor(instant.getTime() / 60_000) * 60_000) / 60_000);
}

/**
 * The instant at which Bucharest's clock shows `date` `time`. Two passes, so a time on the
 * day the clocks change gets the offset that holds at that time, not at midnight.
 */
export function bucharestToUtc(date: string, time: string): Date {
  const d = DATE_RE.exec(date);
  const t = TIME_RE.exec(time);
  if (!d || !t) throw new Error(`Invalid date or time: ${date} ${time}`);
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  const first = wall - offsetMinutes(new Date(wall)) * 60_000;
  return new Date(wall - offsetMinutes(new Date(first)) * 60_000);
}

export function isIsoDate(value: string | null | undefined): value is string {
  if (!value) return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** Calendar arithmetic on "YYYY-MM-DD", independent of time zones and clock changes. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Today and the following `count - 1` days, in Bucharest. */
export function nextDays(now: Date, count: number): string[] {
  const today = bucharestDate(now);
  return Array.from({ length: count }, (_, index) => addDays(today, index));
}

/** "Mar., 25 nov." / "Tue, 25 Nov": short, for day pickers and booking lists. */
export function formatDay(date: string, locale: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

/** "25 nov. 2026, 18:00" in Bucharest, for report dates and invite expiry. */
export function formatDateTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
