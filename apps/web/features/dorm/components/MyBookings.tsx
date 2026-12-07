"use client";

import { useEffect, useState } from "react";
import { cancelBooking, getMyBookings, setBookingReminder } from "@/features/dorm/backend";
import { buildIcs, downloadIcs } from "@/features/dorm/lib/ics";
import { bucharestDate, bucharestTime } from "@/features/dorm/lib/time";
import type {
  CancelBookingError,
  LaundryBooking,
  SetReminderError,
} from "@/features/dorm/mock/types";
import { dayLabel } from "@/features/dorm/components/LaundryDayGrid";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";

/** "Rezervările mele": upcoming bookings, plus the ones the administrator cancelled. */
export function MyBookings({ version, onChanged }: { version: number; onChanged: () => void }) {
  const t = useMessages();
  const locale = useLocale();
  const [bookings, setBookings] = useState<LaundryBooking[] | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [error, setError] = useState<CancelBookingError | null>(null);
  const [reminderError, setReminderError] = useState<SetReminderError | null>(null);

  useEffect(() => {
    let disposed = false;
    getMyBookings()
      .then((loaded) => {
        if (!disposed) setBookings(loaded);
      })
      .catch(() => {
        if (!disposed) setBookings((current) => current ?? []);
      });
    return () => {
      disposed = true;
    };
  }, [version]);

  async function cancel(id: string) {
    setCancelling(id);
    setError(null);
    const result = await cancelBooking(id).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setCancelling(null);
    if (!result.ok) setError(result.error);
    onChanged();
  }

  async function toggleReminder(id: string, remind: boolean) {
    setReminderError(null);
    const result = await setBookingReminder(id, remind).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    if (!result.ok) setReminderError(result.error);
    onChanged();
  }

  function addToCalendar(booking: LaundryBooking) {
    const ics = buildIcs({
      uid: booking.id,
      title: `${t.dorm.laundry.calendarTitle}: ${booking.machineLabel}`,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
    });
    downloadIcs(`spalatorie-${bucharestDate(new Date(booking.startsAt))}.ics`, ics);
  }

  const now = new Date();

  return (
    <section aria-labelledby="my-bookings" className="space-y-2">
      <h2 id="my-bookings" className="text-sm font-semibold">
        {t.dorm.laundry.myBookings}
      </h2>
      {bookings === null ? (
        <p className="note">{t.dorm.loading}</p>
      ) : bookings.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.dorm.laundry.noBookings}</p>
      ) : (
        <ul className="panel divide-y divide-line">
          {bookings.map((booking) => {
            const day = dayLabel(bucharestDate(new Date(booking.startsAt)), now, t, locale);
            const time = `${bucharestTime(booking.startsAt)}–${bucharestTime(booking.endsAt)}`;
            const cancelled = booking.status === "cancelled";
            return (
              <li
                key={booking.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p
                    className={`text-sm font-medium ${cancelled ? "text-fg-subtle line-through" : ""}`}
                  >
                    {day}, {time}
                  </p>
                  <p className="text-sm text-fg-muted">{booking.machineLabel}</p>
                  {cancelled && (
                    <p className="text-sm text-busy">
                      {t.dorm.laundry.cancelled}
                      {booking.cancelReason &&
                        `: ${t.dorm.laundry.cancelReasons[booking.cancelReason]}`}
                    </p>
                  )}
                </div>
                {!cancelled && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addToCalendar(booking)}
                      className={`btn-secondary ${TOUCH}`}
                    >
                      {t.dorm.laundry.addToCalendar}
                    </button>
                    <button
                      type="button"
                      disabled={cancelling !== null}
                      onClick={() => void cancel(booking.id)}
                      className={`btn-secondary ${TOUCH}`}
                    >
                      {cancelling === booking.id ? t.dorm.laundry.cancelling : t.dorm.laundry.cancel}
                    </button>
                  </div>
                )}
                {!cancelled && (
                  <label className={`flex w-full items-center gap-2 text-sm ${TOUCH}`}>
                    <input
                      type="checkbox"
                      checked={booking.remind}
                      onChange={(event) => void toggleReminder(booking.id, event.target.checked)}
                    />
                    {t.dorm.laundry.remindMe}
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="error-text">
          {t.dorm.laundry.cancelErrors[error]}
        </p>
      )}
      {reminderError && (
        <p role="alert" className="error-text">
          {t.dorm.laundry.reminderErrors[reminderError]}
        </p>
      )}
    </section>
  );
}
