import type { Announcement } from "@/features/dorm/mock/types";
import type { Messages } from "@/lib/i18n/messages";

// "Trimite pe WhatsApp" (TODO-54): the first step towards the dorm's WhatsApp groups, with no
// integration at all. A plain wa.me link with the text ready: on a phone it opens WhatsApp, on a
// desktop WhatsApp Web, and the student picks the group. Nothing is sent by us and no account is
// needed. The real sync with the groups is TODO-58, [POSTPONED].

/** The message: the title in bold (WhatsApp's *...*), the text, then the dorm's name. */
export function whatsAppText(
  announcement: Pick<Announcement, "title" | "body">,
  dormName: string,
): string {
  return [`*${announcement.title}*`, announcement.body, `— ${dormName}`]
    .filter((part) => part.trim() !== "")
    .join("\n\n");
}

/** wa.me with the text encoded: diacritics, "&", "#" and new lines all survive the URL. */
export function whatsAppShareUrl(
  announcement: Pick<Announcement, "title" | "body">,
  dormName: string,
): string {
  return `https://wa.me/?text=${encodeURIComponent(whatsAppText(announcement, dormName))}`;
}

export function ShareOnWhatsApp({
  announcement,
  dormName,
  t,
}: {
  announcement: Announcement;
  dormName: string;
  t: Messages;
}) {
  return (
    <a
      href={whatsAppShareUrl(announcement, dormName)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t.dorm.announcements.shareLabel(announcement.title)}
      className="btn-secondary min-h-11"
    >
      {t.dorm.announcements.share}
    </a>
  );
}
