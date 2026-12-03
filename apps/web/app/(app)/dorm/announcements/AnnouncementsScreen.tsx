"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  deleteAnnouncement,
  getDormAnnouncements,
  getMyDorm,
  IS_DEMO,
} from "@/features/dorm/backend";
import { AnnouncementList } from "@/features/dorm/components/AnnouncementList";
import type {
  Announcement,
  DeleteAnnouncementError,
  MyDorm,
} from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

type Scope = "dorm" | "floor";
const SCOPES: Scope[] = ["dorm", "floor"];

/** ?scope=floor is "Etajul meu"; anything else is the whole dorm, so nothing is hidden by default. */
export function scopeFrom(value: string | null): Scope {
  return value === "floor" ? "floor" : "dorm";
}

type Loaded =
  | { member: false }
  | { member: true; dorm: MyDorm; announcements: Announcement[]; now: Date };

export function AnnouncementsScreen() {
  const t = useMessages();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const scope = scopeFrom(searchParams.get("scope"));
  const justPosted = searchParams.get("posted") === "1";
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<DeleteAnnouncementError | null>(null);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    Promise.all([getMyDorm(), getDormAnnouncements(scope === "floor")])
      .then(([dorm, announcements]) => {
        if (disposed) return;
        setData(
          dorm && announcements
            ? { member: true, dorm, announcements, now: new Date() }
            : { member: false },
        );
        setFailed(false);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [scope, version]);

  function chooseScope(next: Scope) {
    const params = new URLSearchParams(searchParams);
    params.delete("posted");
    if (next === "floor") params.set("scope", "floor");
    else params.delete("scope");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  async function remove(announcement: Announcement) {
    setBusyId(announcement.id);
    setRemoveError(null);
    const result = await deleteAnnouncement(announcement.id).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setBusyId(null);
    if (!result.ok) setRemoveError(result.error);
    reload();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm" className="link text-sm">
          {t.dorm.announcements.back}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.announcements.title}</h1>
          {data?.member && (
            <Link href="/dorm/announcements/new" className="btn-primary min-h-11">
              {t.dorm.announcements.new}
            </Link>
          )}
        </div>
        <p className="text-sm text-fg-muted">{t.dorm.announcements.intro}</p>
      </div>

      {justPosted && (
        <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
          {t.dorm.announcements.posted}
        </p>
      )}

      {failed && !data && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.dorm.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {t.dorm.retry}
          </button>
        </div>
      )}
      {!failed && !data && <p className="note">{t.dorm.loading}</p>}

      {data && !data.member && (
        <p className="panel px-4 py-4 text-sm text-fg-muted">
          {t.dorm.announcements.notMember}{" "}
          <Link href="/dorm" className="link">
            {t.dorm.home.join}
          </Link>
        </p>
      )}

      {data?.member && (
        <section aria-labelledby="announcements-filter" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span id="announcements-filter" className="field-label">
              {t.dorm.announcements.filterLabel}
            </span>
            <div role="group" aria-labelledby="announcements-filter" className="flex gap-2">
              {SCOPES.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === scope}
                  onClick={() => chooseScope(option)}
                  className="btn-secondary min-h-11 px-3 aria-pressed:border-fg aria-pressed:bg-fg aria-pressed:text-canvas"
                >
                  {option === "floor"
                    ? `${t.dorm.announcements.filters.floor} (${t.dorm.home.floor(data.dorm.room.floor)})`
                    : t.dorm.announcements.filters.dorm}
                </button>
              ))}
            </div>
          </div>
          {removeError && (
            <p role="alert" className="error-text">
              {t.dorm.announcements.removeErrors[removeError]}
            </p>
          )}
          <AnnouncementList
            announcements={data.announcements}
            dormName={data.dorm.dorm.name}
            empty={
              scope === "floor" ? t.dorm.announcements.emptyFloor : t.dorm.announcements.empty
            }
            now={data.now}
            busyId={busyId}
            onRemove={(announcement) => void remove(announcement)}
          />
          <p className="note">{t.dorm.announcements.shareNote}</p>
        </section>
      )}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
