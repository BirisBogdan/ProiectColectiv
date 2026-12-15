"use client";

import { useEffect, useRef, useState } from "react";
import { bookSlot, getLaundryDay } from "@/features/dorm/backend";
import { MachineStatus } from "@/features/dorm/components/MachineStatus";
import {
  addDays,
  bucharestDate,
  bucharestTime,
  formatDay,
  nextDays,
  isIsoDate,
} from "@/features/dorm/lib/time";
import type {
  BookError,
  LaundryMachineDay,
  LaundrySlot,
  SlotState,
} from "@/features/dorm/mock/types";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

export const BOOKABLE_DAYS = 7; // today and the next 6, as book_laundry_slot allows

/** Every slot says what it is in words, not only in colour. */
export function slotLabel(state: SlotState, t: Messages): string {
  return t.dorm.laundry.slots[state];
}

export function bookErrorMessage(error: BookError, t: Messages): string {
  return t.dorm.laundry.bookErrors[error];
}

/** "18:00–19:30", in Romania's time zone whatever the phone's zone is. */
export function slotTimeRange(slot: Pick<LaundrySlot, "startsAt" | "endsAt">): string {
  return `${bucharestTime(slot.startsAt)}–${bucharestTime(slot.endsAt)}`;
}

/** The ?day= of the URL when it is one of the bookable days, otherwise today. */
export function pickDay(param: string | null, now: Date): string {
  const days = nextDays(now, BOOKABLE_DAYS);
  return isIsoDate(param) && days.includes(param) ? param : days[0];
}

/** "Azi", "Mâine", or "Joi, 26 nov.". */
export function dayLabel(date: string, now: Date, t: Messages, locale: string): string {
  const today = bucharestDate(now);
  if (date === today) return t.dorm.laundry.today;
  if (date === addDays(today, 1)) return t.dorm.laundry.tomorrow;
  return formatDay(date, locale);
}

const TOUCH = "min-h-11";

const SLOT_STYLE: Record<SlotState, string> = {
  free: "border-line-strong bg-surface hover:border-fg-subtle hover:bg-surface-2 cursor-pointer",
  mine: "border-fg bg-surface-3 font-semibold",
  booked: "border-line bg-canvas text-fg-subtle",
  past: "border-transparent bg-canvas text-fg-subtle/70",
};

// Both remember their day, so switching days drops them without an extra effect.
type Picked = { day: string; machine: LaundryMachineDay; slot: LaundrySlot };
type Feedback = { day: string; kind: "booked" } | { day: string; kind: "error"; error: BookError };

export function LaundryDayGrid({
  day,
  isDormAdmin,
  version,
  onChanged,
}: {
  day: string;
  isDormAdmin: boolean;
  version: number;
  onChanged: () => void;
}) {
  const t = useMessages();
  const locale = useLocale();
  const [loaded, setLoaded] = useState<{ day: string; machines: LaundryMachineDay[] } | null>(null);
  const machines = loaded?.day === day ? loaded.machines : null;
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [pickedState, setPicked] = useState<Picked | null>(null);
  const picked = pickedState?.day === day ? pickedState : null;
  const [pending, setPending] = useState(false);
  const [feedbackState, setFeedback] = useState<Feedback | null>(null);
  const feedback = feedbackState?.day === day ? feedbackState : null;
  const bookRef = useRef<HTMLButtonElement>(null);
  const loadedDay = useRef<string | null>(null);

  // Load on day change, then every 60 s and when the tab comes back. Refreshes of the same day
  // keep the grid on screen so nothing flickers; switching to another day waits for its slots
  // so nobody can click a slot from the previous day while the new one loads.
  useEffect(() => {
    let disposed = false;
    let latest = 0;

    async function load() {
      const request = ++latest;
      try {
        const result = await getLaundryDay(day);
        if (disposed || request !== latest) return;
        if (!result.ok) throw new Error(result.error);
        setLoaded({ day, machines: result.data });
        loadedDay.current = day;
        setLoadFailed(false);
        setRefreshFailed(false);
      } catch {
        if (disposed || request !== latest) return;
        if (loadedDay.current === day) setRefreshFailed(true);
        else setLoadFailed(true);
      }
    }

    void load();
    const interval = setInterval(() => void load(), 60_000);
    function onVisible() {
      if (document.visibilityState === "visible") void load();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [day, version, attempt]);

  useEffect(() => {
    if (picked) bookRef.current?.focus();
  }, [picked]);

  async function book() {
    if (!picked) return;
    setPending(true);
    const result = await bookSlot(picked.machine.machine.id, picked.slot.startsAt).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setPending(false);
    setPicked(null);
    setFeedback(result.ok ? { day, kind: "booked" } : { day, kind: "error", error: result.error });
    // Booked or not (slot_taken), the grid is out of date: reload it and the bookings.
    onChanged();
  }

  if (loadFailed && !machines) {
    return (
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
    );
  }

  if (!machines) {
    return (
      <p aria-live="polite" className="note">
        {t.dorm.loading}
      </p>
    );
  }

  const selectedId = machines.some((entry) => entry.machine.id === selected)
    ? selected
    : (machines[0]?.machine.id ?? null);
  const now = new Date();

  return (
    <div className="space-y-4">
      {/* Phones: pick one machine; wide screens show every machine in its own column. */}
      <div
        role="group"
        aria-label={t.dorm.laundry.machine}
        className="flex flex-wrap gap-2 lg:hidden"
      >
        {machines.map(({ machine }) => (
          <button
            key={machine.id}
            type="button"
            aria-pressed={machine.id === selectedId}
            onClick={() => setSelected(machine.id)}
            className={`btn-secondary ${TOUCH} aria-pressed:border-fg aria-pressed:bg-surface-3`}
          >
            {machine.label}
            {machine.status !== "working" && (
              <span className="text-busy">· {t.dorm.laundry.outOfOrder}</span>
            )}
          </button>
        ))}
      </div>

      {picked && (
        <div
          role="group"
          aria-label={t.dorm.laundry.confirmTitle}
          className="panel space-y-3 border-fg-subtle px-4 py-4"
        >
          <p className="text-sm font-semibold">{t.dorm.laundry.confirmTitle}</p>
          <p className="text-sm">
            {t.dorm.laundry.confirm(
              picked.machine.machine.label,
              dayLabel(day, now, t, locale).toLocaleLowerCase(locale),
              bucharestTime(picked.slot.startsAt),
              bucharestTime(picked.slot.endsAt),
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              ref={bookRef}
              type="button"
              disabled={pending}
              onClick={() => void book()}
              className={`btn-primary ${TOUCH}`}
            >
              {pending ? t.dorm.laundry.booking : t.dorm.laundry.book}
            </button>
            <button
              type="button"
              onClick={() => setPicked(null)}
              className={`btn-secondary ${TOUCH}`}
            >
              {t.dorm.laundry.back2}
            </button>
          </div>
        </div>
      )}

      {feedback?.kind === "booked" && (
        <p role="status" className="text-sm text-free">
          {t.dorm.laundry.booked}
        </p>
      )}
      {feedback?.kind === "error" && (
        <p role="alert" className="error-text">
          {bookErrorMessage(feedback.error, t)}
        </p>
      )}
      {refreshFailed && (
        <p role="status" className="error-text">
          {t.dorm.laundry.refreshError}
        </p>
      )}

      <div className="grid gap-4 lg:auto-cols-fr lg:grid-flow-col lg:grid-rows-[auto_auto] lg:gap-y-3">
        {machines.map((entry) => {
          const { machine } = entry;
          const bookable = machine.status === "working";
          return (
            <section
              key={machine.id}
              aria-labelledby={`machine-${machine.id}`}
              className={`${machine.id === selectedId ? "" : "hidden"} min-w-0 space-y-3 lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:space-y-0`}
            >
              <header className="space-y-1">
                <h3 id={`machine-${machine.id}`} className="font-semibold">
                  {machine.label}
                </h3>
                <p className="note">{t.dorm.laundry.kinds[machine.kind]}</p>
                <MachineStatus day={entry} isDormAdmin={isDormAdmin} onChanged={onChanged} />
              </header>
              <ul className="space-y-1.5">
                {entry.slots.map((slot) => {
                  const canBook = bookable && slot.state === "free";
                  const isPicked =
                    picked?.slot.startsAt === slot.startsAt &&
                    picked.machine.machine.id === machine.id;
                  const content = (
                    <>
                      <span className="font-mono tabular-nums">{slotTimeRange(slot)}</span>
                      <span>
                        {canBook || slot.state !== "free"
                          ? slotLabel(slot.state, t)
                          : t.dorm.laundry.outOfOrder}
                      </span>
                    </>
                  );
                  const base = `flex ${TOUCH} w-full items-center justify-between gap-3 rounded-md border px-3 text-sm`;
                  return (
                    <li key={slot.startsAt}>
                      {canBook ? (
                        <button
                          type="button"
                          aria-pressed={isPicked}
                          onClick={() => {
                            setFeedback(null);
                            setPicked({ day, machine: entry, slot });
                          }}
                          className={`${base} ${SLOT_STYLE.free} text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg aria-pressed:border-fg aria-pressed:bg-surface-3`}
                        >
                          {content}
                        </button>
                      ) : (
                        <div
                          className={`${base} ${bookable ? SLOT_STYLE[slot.state] : SLOT_STYLE.past}`}
                        >
                          {content}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="note">
        {t.dorm.laundry.timezone} {t.dorm.laundry.updated}
      </p>
    </div>
  );
}
