"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getMyDorm } from "@/features/dorm/backend";
import { AnnouncementForm } from "@/features/dorm/components/AnnouncementForm";
import type { MyDorm } from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

export default function NewAnnouncementPage() {
  const t = useMessages();
  // The form needs the floor ("Etajul meu") and whether the user is the dorm_admin.
  const [dorm, setDorm] = useState<MyDorm | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    getMyDorm()
      .then((loaded) => {
        if (disposed) return;
        setDorm(loaded);
        setFailed(false);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [attempt]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm/announcements" className="link text-sm">
          {t.dorm.announcements.backToList}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.announcements.newTitle}</h1>
      </div>

      {failed && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.dorm.error}</p>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="btn-secondary"
          >
            {t.dorm.retry}
          </button>
        </div>
      )}
      {!failed && dorm === undefined && <p className="note">{t.dorm.loading}</p>}
      {dorm === null && (
        <p className="panel px-4 py-4 text-sm text-fg-muted">
          {t.dorm.announcements.errors.not_member}{" "}
          <Link href="/dorm" className="link">
            {t.dorm.home.join}
          </Link>
        </p>
      )}
      {dorm && <AnnouncementForm dorm={dorm} />}
    </div>
  );
}
