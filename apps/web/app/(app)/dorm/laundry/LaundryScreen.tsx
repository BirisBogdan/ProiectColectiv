"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getMyDorm, IS_DEMO } from "@/features/dorm/backend";
import {
  BOOKABLE_DAYS,
  dayLabel,
  LaundryDayGrid,
  pickDay,
} from "@/features/dorm/components/LaundryDayGrid";
import { MyBookings } from "@/features/dorm/components/MyBookings";
import { nextDays } from "@/features/dorm/lib/time";
import type { MyDorm } from "@/features/dorm/mock/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

export function LaundryScreen() {
  const t = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [now] = useState(() => new Date());
  const day = pickDay(searchParams.get("day"), now);
  const [dorm, setDorm] = useState<MyDorm | null | undefined>(undefined);
  // Bumped after a booking, a cancellation or a machine change: both lists reload.
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    getMyDorm()
      .then((loaded) => !disposed && setDorm(loaded))
      .catch(() => !disposed && setDorm(null));
    return () => {
      disposed = true;
    };
  }, [version]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/dorm" className="link text-sm">
          {t.dorm.laundry.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.laundry.title}</h1>
        {dorm && <p className="text-sm text-fg-muted">{dorm.dorm.name}</p>}
      </div>

      {dorm === undefined && <p className="note">{t.dorm.loading}</p>}
      {dorm === null && (
        <p className="panel px-4 py-4 text-sm text-fg-muted">
          {t.dorm.laundry.bookErrors.not_member}{" "}
          <Link href="/dorm" className="link">
            {t.dorm.home.join}
          </Link>
        </p>
      )}

      {dorm && (
        <>
          <MyBookings version={version} onChanged={changed} />

          <section aria-labelledby="laundry-day" className="space-y-4">
            <h2 id="laundry-day" className="text-sm font-semibold">
              {t.dorm.laundry.day}
            </h2>
            <div role="group" aria-labelledby="laundry-day" className="flex flex-wrap gap-2">
              {nextDays(now, BOOKABLE_DAYS).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === day}
                  onClick={() => {
                    const params = new URLSearchParams(searchParams);
                    params.set("day", option);
                    router.replace(`${pathname}?${params}`, { scroll: false });
                  }}
                  className="btn-secondary min-h-11 px-3 aria-pressed:border-fg aria-pressed:bg-fg aria-pressed:text-canvas"
                >
                  {dayLabel(option, now, t, locale)}
                </button>
              ))}
            </div>
            <LaundryDayGrid
              day={day}
              isDormAdmin={dorm.isDormAdmin}
              version={version}
              onChanged={changed}
            />
          </section>
        </>
      )}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
