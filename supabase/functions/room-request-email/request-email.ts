// The text of the emails about room requests (TODO-72). Pure functions: no network, no database, so
// they are tested without a running stack. Times are always written in Romanian time.
// The email to the faculty names the student by display name only, never by email address.

import type { DecisionStatus } from "./rules.ts";

export interface RequestForEmail {
  roomCode: string; // "C510"
  buildingName: string; // "Clădirea Centrală"
  startsAt: string; // ISO 8601
  endsAt: string; // ISO 8601
  attendees: number;
  reason: string;
  requesterName: string; // the display name, never the email address
}

const WEEKDAYS: Record<string, string> = {
  Mon: "luni",
  Tue: "marți",
  Wed: "miercuri",
  Thu: "joi",
  Fri: "vineri",
  Sat: "sâmbătă",
  Sun: "duminică",
};
const MONTHS_SHORT = ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sept.", "oct.", "nov.", "dec."];

interface LocalTime {
  weekday: string;
  day: number;
  month: number; // 1-12
  year: number;
  hour: string; // "16"
  minute: string; // "00"
}

function bucharest(iso: string): LocalTime {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday: WEEKDAYS[get("weekday")] ?? get("weekday"),
    day: Number(get("day")),
    month: Number(get("month")),
    year: Number(get("year")),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function dayLabel(t: LocalTime): string {
  return `${t.weekday} ${t.day} ${MONTHS_SHORT[t.month - 1]}`;
}

/** "joi 18 dec., 16:00–18:00" in Romanian time; the end carries its own day when it is another one. */
export function formatInterval(startsAt: string, endsAt: string): string {
  const start = bucharest(startsAt);
  const end = bucharest(endsAt);
  const sameDay = start.day === end.day && start.month === end.month && start.year === end.year;
  const from = `${start.hour}:${start.minute}`;
  const to = `${end.hour}:${end.minute}`;
  return sameDay ? `${dayLabel(start)}, ${from}–${to}` : `${dayLabel(start)}, ${from} – ${dayLabel(end)}, ${to}`;
}

/** "1 persoană", "25 de persoane", "12 persoane": Romanian puts "de" after 20 and up. */
export function peopleLabel(count: number): string {
  if (count === 1) return "1 persoană";
  const lastTwo = count % 100;
  return lastTwo >= 1 && lastTwo <= 19 ? `${count} persoane` : `${count} de persoane`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

type Email = { subject: string; text: string; html: string };

/** To the faculty: a new request is waiting for an answer. */
export function buildNewRequestEmail(request: RequestForEmail, siteUrl: string): Email {
  const when = formatInterval(request.startsAt, request.endsAt);
  const people = peopleLabel(request.attendees);
  const link = `${trimSlash(siteUrl)}/admin/requests`;
  const subject = `[UBB Campus] Cerere nouă: sala ${request.roomCode}, ${when}, ${people}`;

  const text = [
    "A apărut o cerere nouă pentru o sală.",
    "",
    `Sala: ${request.roomCode}, ${request.buildingName}`,
    `Intervalul: ${when}`,
    `Număr de persoane: ${request.attendees}`,
    `Cerută de: ${request.requesterName}`,
    "",
    "Motivul:",
    request.reason,
    "",
    `Răspunsul se dă aici: ${link}`,
  ].join("\n");

  // Everything a student typed goes through escapeHtml.
  const html = [
    "<p>A apărut o cerere nouă pentru o sală.</p>",
    "<ul>",
    `<li><strong>Sala:</strong> ${escapeHtml(request.roomCode)}, ${escapeHtml(request.buildingName)}</li>`,
    `<li><strong>Intervalul:</strong> ${escapeHtml(when)}</li>`,
    `<li><strong>Număr de persoane:</strong> ${request.attendees}</li>`,
    `<li><strong>Cerută de:</strong> ${escapeHtml(request.requesterName)}</li>`,
    "</ul>",
    "<p><strong>Motivul:</strong></p>",
    `<p>${escapeHtml(request.reason).replaceAll("\n", "<br>")}</p>`,
    `<p><a href="${escapeHtml(link)}">Deschide cererile</a></p>`,
  ].join("\n");

  return { subject, text, html };
}

const DECISION_TEXTS: Record<DecisionStatus, { subject: (room: string) => string; headline: string }> = {
  approved: {
    subject: (room) => `Cererea ta pentru sala ${room} a fost aprobată`,
    headline: "Cererea ta pentru o sală a fost aprobată.",
  },
  rejected: {
    subject: (room) => `Cererea ta pentru sala ${room} a fost respinsă`,
    headline: "Cererea ta pentru o sală a fost respinsă.",
  },
  cancelled: {
    subject: (room) => `Aprobarea pentru sala ${room} a fost retrasă`,
    headline: "Facultatea a retras aprobarea pentru sala pe care o ceruseși.",
  },
};

/** To the student: the faculty's answer, with the note the faculty wrote (if any). */
export function buildDecisionEmail(
  request: RequestForEmail,
  status: DecisionStatus,
  note: string | null,
  siteUrl: string,
): Email {
  const texts = DECISION_TEXTS[status];
  const when = formatInterval(request.startsAt, request.endsAt);
  const link = `${trimSlash(siteUrl)}/rooms/requests`;
  const subject = `[UBB Campus] ${texts.subject(request.roomCode)}`;
  const cleanNote = note?.trim() ? note.trim() : null;

  const text = [
    texts.headline,
    "",
    `Sala: ${request.roomCode}, ${request.buildingName}`,
    `Intervalul: ${when}`,
    "",
    cleanNote ? `Nota facultății:\n${cleanNote}` : "Facultatea nu a lăsat nicio notă.",
    "",
    `Cererile tale: ${link}`,
  ].join("\n");

  const html = [
    `<p>${escapeHtml(texts.headline)}</p>`,
    "<ul>",
    `<li><strong>Sala:</strong> ${escapeHtml(request.roomCode)}, ${escapeHtml(request.buildingName)}</li>`,
    `<li><strong>Intervalul:</strong> ${escapeHtml(when)}</li>`,
    "</ul>",
    cleanNote
      ? `<p><strong>Nota facultății:</strong></p><p>${escapeHtml(cleanNote).replaceAll("\n", "<br>")}</p>`
      : "<p>Facultatea nu a lăsat nicio notă.</p>",
    `<p><a href="${escapeHtml(link)}">Vezi cererile tale</a></p>`,
  ].join("\n");

  return { subject, text, html };
}
