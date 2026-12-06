// The text of the email about a maintenance report (TODO-47). Pure functions: no network, no
// database, so they are tested without a running stack.
// The email never holds the student's email address, only the display name (OQ-3).

export const CATEGORY_LABELS: Record<string, string> = {
  plumbing: "Instalații sanitare",
  electrical: "Instalații electrice",
  heating: "Încălzire",
  furniture: "Mobilier",
  internet: "Internet",
  laundry: "Spălătorie",
  cleaning: "Curățenie",
  other: "Altele",
};

export interface ReportForEmail {
  category: string;
  description: string;
  location: string | null; // a common space, e.g. "Holul de la etajul 1"
  roomNumber: string | null; // the author's room, when the report is about it
  dormName: string;
  authorName: string; // the display name, never the email address
  createdAt: string; // ISO 8601
  photoUrl: string | null; // a signed link, valid for PHOTO_LINK_DAYS days
}

export const PHOTO_LINK_DAYS = 7;

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? CATEGORY_LABELS.other;
}

/** "Camera 214", or the common space, or a dash when the report names neither. */
export function placeOf(report: Pick<ReportForEmail, "roomNumber" | "location">): string {
  if (report.roomNumber) return `camera ${report.roomNumber}`;
  if (report.location) return report.location;
  return "spațiu comun";
}

/** "07.12.2026, 00:01", in Romanian time whatever the server's zone is. */
export function formatBucharest(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")}, ${get("hour")}:${get("minute")}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildReportEmail(report: ReportForEmail): { subject: string; text: string; html: string } {
  const category = categoryLabel(report.category);
  const place = placeOf(report);
  const when = formatBucharest(report.createdAt);
  const subject = `[UBB Campus] Raport nou: ${category}, ${place}, ${report.dormName}`;

  const photoLine = report.photoUrl
    ? `Poza (linkul e valabil ${PHOTO_LINK_DAYS} zile): ${report.photoUrl}`
    : "Poza: fără poză";

  const text = [
    `A apărut un raport nou în ${report.dormName}.`,
    "",
    `Categoria: ${category}`,
    `Locul: ${place}`,
    `Data și ora: ${when}`,
    `Trimis de: ${report.authorName}`,
    "",
    "Descrierea:",
    report.description,
    "",
    photoLine,
  ].join("\n");

  // Everything a student typed goes through escapeHtml.
  const photoHtml = report.photoUrl
    ? `<p>Poza (linkul e valabil ${PHOTO_LINK_DAYS} zile): <a href="${escapeHtml(report.photoUrl)}">deschide poza</a></p>`
    : "<p>Poza: fără poză</p>";
  const html = [
    `<p>A apărut un raport nou în ${escapeHtml(report.dormName)}.</p>`,
    "<ul>",
    `<li><strong>Categoria:</strong> ${escapeHtml(category)}</li>`,
    `<li><strong>Locul:</strong> ${escapeHtml(place)}</li>`,
    `<li><strong>Data și ora:</strong> ${escapeHtml(when)}</li>`,
    `<li><strong>Trimis de:</strong> ${escapeHtml(report.authorName)}</li>`,
    "</ul>",
    "<p><strong>Descrierea:</strong></p>",
    `<p>${escapeHtml(report.description).replaceAll("\n", "<br>")}</p>`,
    photoHtml,
  ].join("\n");

  return { subject, text, html };
}
