"use client";

import { useState } from "react";
import { ShareOnWhatsApp } from "@/features/dorm/components/ShareOnWhatsApp";
import { formatDateTime } from "@/features/dorm/lib/time";
import type { Announcement } from "@/features/dorm/mock/types";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "acum 2 ore" / "2 hours ago". Under a minute (or a clock a little ahead): "chiar acum".
 * The list is newest first, so minutes, hours and days are enough; an announcement lives 7 days.
 */
export function timeAgo(iso: string, now: Date, locale: string, t: Messages): string {
  const elapsed = now.getTime() - new Date(iso).getTime();
  if (elapsed < MINUTE) return t.dorm.announcements.justNow;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  if (elapsed < HOUR) return format.format(-Math.floor(elapsed / MINUTE), "minute");
  if (elapsed < DAY) return format.format(-Math.floor(elapsed / HOUR), "hour");
  return format.format(-Math.floor(elapsed / DAY), "day");
}

const TOUCH = "min-h-11";

export function AnnouncementList({
  announcements,
  dormName,
  empty,
  now,
  busyId = null,
  onRemove,
}: {
  announcements: Announcement[];
  dormName: string;
  empty: string;
  now: Date;
  busyId?: string | null;
  onRemove: (announcement: Announcement) => void;
}) {
  const t = useMessages();
  const locale = useLocale();
  // One confirmation at a time, in the page (no window.confirm), like DormHome's "leave".
  const [confirming, setConfirming] = useState<string | null>(null);

  if (announcements.length === 0) {
    return <p className="panel px-4 py-6 text-center text-sm text-fg-muted">{empty}</p>;
  }

  // In the order the backend gives: official first, then the newest (dorm_announcements).
  return (
    <ul className="space-y-3">
      {announcements.map((announcement) => (
        <li
          key={announcement.id}
          className={`panel space-y-2 px-4 py-3 ${announcement.isOfficial ? "border-fg-subtle" : ""}`}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {announcement.isOfficial && (
              <span className="inline-flex items-center rounded-md border border-fg-subtle bg-surface-3 px-2 py-0.5 font-semibold">
                {t.dorm.announcements.official}
              </span>
            )}
            <span className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 font-medium text-fg-muted">
              {t.dorm.announcements.categories[announcement.category]}
            </span>
            <span className="text-fg-subtle">
              {announcement.floor === null
                ? t.dorm.announcements.scopeDorm
                : t.dorm.announcements.scopeFloor(announcement.floor)}
            </span>
          </div>

          <h3 className="font-semibold break-words">{announcement.title}</h3>
          {announcement.body && (
            <p className="text-sm break-words whitespace-pre-line text-fg-muted">
              {announcement.body}
            </p>
          )}
          <p className="note">
            {t.dorm.announcements.by(announcement.authorName)} ·{" "}
            <time
              dateTime={announcement.createdAt}
              title={formatDateTime(announcement.createdAt, locale)}
            >
              {timeAgo(announcement.createdAt, now, locale, t)}
            </time>
          </p>

          {confirming === announcement.id ? (
            <div
              role="group"
              aria-label={t.dorm.announcements.remove}
              className="space-y-2 border-t border-line pt-3"
            >
              <p className="text-sm">{t.dorm.announcements.removeConfirm}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => {
                    setConfirming(null);
                    onRemove(announcement);
                  }}
                  className={`btn ${TOUCH} border border-busy/50 text-busy hover:bg-busy/10`}
                >
                  {t.dorm.announcements.removeYes}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setConfirming(null)}
                  className={`btn-secondary ${TOUCH}`}
                >
                  {t.dorm.announcements.removeNo}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <ShareOnWhatsApp announcement={announcement} dormName={dormName} t={t} />
              {announcement.canDelete && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => setConfirming(announcement.id)}
                  className={`btn-secondary ${TOUCH}`}
                >
                  {busyId === announcement.id
                    ? t.dorm.announcements.removing
                    : t.dorm.announcements.remove}
                </button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
