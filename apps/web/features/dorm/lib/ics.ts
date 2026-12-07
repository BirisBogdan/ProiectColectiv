// "Adaugă în calendar" (TODO-57): an .ics file made in the browser, without a library.
// One event with the slot's times in UTC (so the phone shows Bucharest time whatever its zone is,
// also on the days the clocks change) and an alarm 30 minutes before.

export interface IcsEvent {
  /** Stable id of the event, so adding it twice does not make two events (the booking id). */
  uid: string;
  title: string;
  startsAt: string;
  endsAt: string;
  /** When the file is made; a parameter so tests do not depend on the clock. */
  now?: Date;
  alarmMinutes?: number;
}

/** 2026-12-07T16:00:00.000Z → 20261207T160000Z */
export function icsUtc(instant: Date | string): string {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

/** Backslash, semicolon, comma and line breaks must be escaped in a text value (RFC 5545). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Lines are cut at 75 bytes; the rest goes on the next line, which starts with a space. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  // The first line holds 75 bytes, the next ones 74 (they start with the space).
  let limit = 75;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit) {
      chunks.push(current);
      current = "";
      bytes = 0;
      limit = 74;
    }
    current += char;
    bytes += size;
  }
  chunks.push(current);
  return chunks.join("\r\n ");
}

export function buildIcs(event: IcsEvent): string {
  const minutes = event.alarmMinutes ?? 30;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//UBB Campus//Spalatorie//RO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(event.uid)}@ubb-campus`,
    `DTSTAMP:${icsUtc(event.now ?? new Date())}`,
    `DTSTART:${icsUtc(event.startsAt)}`,
    `DTEND:${icsUtc(event.endsAt)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(event.title)}`,
    `TRIGGER:-PT${minutes}M`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

/** Starts the download of the file in the browser. */
export function downloadIcs(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
