"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  bucharestDate,
  bucharestTime,
  bucharestToUtc,
  formatDay,
  isIsoDate,
} from "@/features/dorm/lib/time";
import {
  createRoomRequest,
  type RoomRequest,
  type RoomRequestError,
} from "@/features/rooms/request-source";
import {
  CLOSES_AT,
  MAX_AHEAD_MS,
  MAX_DURATION_MS,
  MAX_PENDING,
  MIN_NOTICE_MS,
  OPENS_AT,
  REASON_MAX,
  REASON_MIN,
} from "@/features/rooms/request-rules";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

// TODO-73: the form of "Cere sala". It only asks; the room is not reserved until the
// faculty_admin approves (TODO-70). The rules are in create_room_request (TODO-69, numbers in
// features/rooms/request-rules.ts); the checks here only point at the field to fix.

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** "08:00", "08:30", ... "22:00": the times a request can start or end at. */
export const TIME_SLOTS: string[] = (() => {
  const [openHour] = OPENS_AT.split(":").map(Number);
  const [closeHour] = CLOSES_AT.split(":").map(Number);
  const slots: string[] = [];
  for (let minutes = openHour * 60; minutes <= closeHour * 60; minutes += 30) {
    const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    slots.push(`${hour}:${String(minutes % 60).padStart(2, "0")}`);
  }
  return slots;
})();

export interface RoomRequestFormValues {
  /** "YYYY-MM-DD" in Bucharest; "" until chosen. */
  date: string;
  /** "HH:MM", one of TIME_SLOTS. */
  start: string;
  end: string;
  /** As typed, so "" and "abc" can be told apart from a number. */
  attendees: string;
  reason: string;
}

export type RoomRequestFormErrors = Partial<
  Record<"date" | "endBeforeStart" | "attendees" | "reasonShort" | "reasonLong", true>
>;

/** What is wrong with the form, field by field; an empty object means it can be sent. */
export function validateRoomRequest(values: RoomRequestFormValues): RoomRequestFormErrors {
  const errors: RoomRequestFormErrors = {};
  const reason = values.reason.trim();
  if (!isIsoDate(values.date)) errors.date = true;
  if (values.end <= values.start) errors.endBeforeStart = true;
  if (!/^\d+$/.test(values.attendees.trim()) || Number(values.attendees) < 1) {
    errors.attendees = true;
  }
  if (reason.length < REASON_MIN) errors.reasonShort = true;
  if (reason.length > REASON_MAX) errors.reasonLong = true;
  return errors;
}

const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

/** A `?start=` / `?end=` value as a Bucharest date and time: "2026-12-14T18:00" or an ISO instant. */
function parseMoment(value: string | null): { date: string; time: string } | null {
  if (!value) return null;
  const local = LOCAL_RE.exec(value);
  if (local) return isIsoDate(local[1]) ? { date: local[1], time: local[2] } : null;
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return null;
  return { date: bucharestDate(instant), time: bucharestTime(instant) };
}

/**
 * The form's first values. `?start=&end=` (a free interval chosen in /rooms/[id]/week) fill
 * the day and the times when they are on the same day and on the half-hour grid; anything
 * else is ignored and the form starts empty, at 10:00–12:00.
 */
export function initialRequestValues(
  start: string | null,
  end: string | null,
): RoomRequestFormValues {
  const empty: RoomRequestFormValues = {
    date: "",
    start: "10:00",
    end: "12:00",
    attendees: "",
    reason: "",
  };
  const from = parseMoment(start);
  const to = parseMoment(end);
  if (
    !from ||
    !to ||
    from.date !== to.date ||
    !TIME_SLOTS.includes(from.time) ||
    !TIME_SLOTS.includes(to.time) ||
    to.time <= from.time
  ) {
    return empty;
  }
  return { ...empty, date: from.date, start: from.time, end: to.time };
}

/**
 * Where an error of create_room_request is shown: next to the times, the people, the reason, or
 * on top.
 */
export function errorPlace(error: RoomRequestError): "when" | "attendees" | "reason" | "form" {
  switch (error) {
    case "invalid_time":
    case "too_soon":
    case "too_far":
    case "too_long":
    case "outside_hours":
    case "room_has_class":
    case "room_taken":
      return "when";
    case "invalid_attendees":
    case "over_capacity":
      return "attendees";
    case "invalid_reason":
      return "reason";
    default:
      return "form";
  }
}

/** The message for an error of create_room_request, with the numbers of the rules. */
export function requestErrorText(error: RoomRequestError, t: Messages): string {
  const errors = t.rooms.request.errors;
  switch (error) {
    case "too_soon":
      return errors.too_soon(MIN_NOTICE_MS / HOUR_MS);
    case "too_far":
      return errors.too_far(MAX_AHEAD_MS / DAY_MS);
    case "too_long":
      return errors.too_long(MAX_DURATION_MS / HOUR_MS);
    case "outside_hours":
      return errors.outside_hours(OPENS_AT, CLOSES_AT);
    case "too_many_pending":
      return errors.too_many_pending(MAX_PENDING);
    case "invalid_reason":
      return errors.invalid_reason(REASON_MIN, REASON_MAX);
    default:
      return errors[error];
  }
}

// At least 44px high, so they are easy to hit on a phone.
const TOUCH = "min-h-11";

export function RoomRequestForm({
  roomId,
  roomCode,
  capacity,
  initial,
}: {
  roomId: string;
  roomCode: string;
  capacity: number | null;
  initial: RoomRequestFormValues;
}) {
  const t = useMessages();
  const locale = useLocale();
  const r = t.rooms.request;
  const id = useId();
  const [values, setValues] = useState<RoomRequestFormValues>(initial);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<RoomRequestError | null>(null);
  const [sent, setSent] = useState<RoomRequest | null>(null);

  const errors = validateRoomRequest(values);
  const has = (key: keyof RoomRequestFormErrors) => touched && Boolean(errors[key]);
  const set = (patch: Partial<RoomRequestFormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    setError(null);
  };

  // Hints for the date picker only; the rule is in create_room_request.
  // Computed once, when the form opens, so a re-render does not move them.
  const [{ tomorrow, lastDay }] = useState(() => {
    const now = new Date().getTime();
    return {
      tomorrow: bucharestDate(new Date(now + DAY_MS)),
      lastDay: bucharestDate(new Date(now + MAX_AHEAD_MS)),
    };
  });

  async function submit() {
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    setPending(true);
    setError(null);
    const result = await createRoomRequest({
      roomId,
      startsAt: bucharestToUtc(values.date, values.start).toISOString(),
      endsAt: bucharestToUtc(values.date, values.end).toISOString(),
      attendees: Number(values.attendees),
      reason: values.reason.trim(),
    }).catch(() => ({ ok: false as const, error: "failed" as const }));
    setPending(false);
    if (result.ok) setSent(result.data);
    else setError(result.error);
  }

  if (sent) {
    return (
      <section role="status" className="panel space-y-3 px-4 py-4 sm:px-5">
        <h2 className="text-lg font-semibold">{r.sent}</h2>
        <p className="text-sm text-fg-muted">
          {r.sentDetail(
            roomCode,
            formatDay(bucharestDate(new Date(sent.startsAt)), locale),
            bucharestTime(sent.startsAt),
            bucharestTime(sent.endsAt),
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {/* The page of TODO-74. */}
          <Link href="/rooms/requests" className={`btn-primary ${TOUCH}`}>
            {r.myRequests}
          </Link>
          <Link href={`/rooms/${encodeURIComponent(roomId)}`} className={`btn-secondary ${TOUCH}`}>
            {r.back}
          </Link>
        </div>
      </section>
    );
  }

  const place = error ? errorPlace(error) : null;
  const whenInvalid = has("date") || has("endBeforeStart") || place === "when";
  const reasonLength = values.reason.trim().length;
  const reasonInvalid =
    has("reasonShort") || Boolean(errors.reasonLong) || place === "reason";

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="space-y-6"
    >
      {place === "form" && error && (
        <p role="alert" className="error-text">
          {requestErrorText(error, t)}
        </p>
      )}

      <fieldset className="space-y-3" aria-describedby={whenInvalid ? `${id}-when` : undefined}>
        <legend className="mb-2 text-sm font-semibold">{r.when}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="field-label">{r.date}</span>
            <input
              type="date"
              value={values.date}
              min={tomorrow}
              max={lastDay}
              onChange={(event) => set({ date: event.target.value })}
              aria-invalid={has("date") || place === "when"}
              className={`field ${TOUCH}`}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="field-label">{r.start}</span>
            <select
              value={values.start}
              onChange={(event) => set({ start: event.target.value })}
              aria-invalid={has("endBeforeStart") || place === "when"}
              className={`field ${TOUCH}`}
            >
              {TIME_SLOTS.slice(0, -1).map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="field-label">{r.end}</span>
            <select
              value={values.end}
              onChange={(event) => set({ end: event.target.value })}
              aria-invalid={has("endBeforeStart") || place === "when"}
              className={`field ${TOUCH}`}
            >
              {TIME_SLOTS.slice(1).map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </label>
        </div>
        {whenInvalid && (
          <p id={`${id}-when`} role="alert" className="error-text">
            {has("date")
              ? r.fields.date
              : has("endBeforeStart")
                ? r.fields.endBeforeStart
                : error && requestErrorText(error, t)}
          </p>
        )}
      </fieldset>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">{r.attendees}</span>
        <input
          inputMode="numeric"
          autoComplete="off"
          value={values.attendees}
          onChange={(event) => set({ attendees: event.target.value })}
          aria-invalid={has("attendees") || place === "attendees"}
          aria-describedby={`${id}-attendees`}
          className={`field ${TOUCH} max-w-40`}
        />
        <span
          id={`${id}-attendees`}
          className={`block text-xs ${has("attendees") || place === "attendees" ? "text-busy" : "text-fg-subtle"}`}
        >
          {has("attendees")
            ? r.fields.attendees
            : place === "attendees" && error
              ? requestErrorText(error, t)
              : capacity !== null
                ? r.capacity(capacity)
                : ""}
        </span>
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">{r.reason}</span>
        <textarea
          value={values.reason}
          onChange={(event) => set({ reason: event.target.value })}
          rows={4}
          placeholder={r.reasonPlaceholder}
          aria-invalid={reasonInvalid}
          aria-describedby={`${id}-reason`}
          className="field h-auto py-2"
        />
        <span
          id={`${id}-reason`}
          className={`block text-xs tabular-nums ${reasonInvalid ? "text-busy" : "text-fg-subtle"}`}
        >
          {has("reasonShort")
            ? r.fields.reasonShort(REASON_MIN)
            : errors.reasonLong
              ? r.fields.reasonLong(REASON_MAX)
              : place === "reason" && error
                ? requestErrorText(error, t)
                : r.reasonCount(reasonLength, REASON_MIN, REASON_MAX)}
        </span>
      </label>

      <p className="panel px-4 py-3 text-sm text-fg-muted">{r.notice}</p>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={`btn-primary ${TOUCH}`}>
          {pending ? r.sending : r.send}
        </button>
        <Link href={`/rooms/${encodeURIComponent(roomId)}`} className={`btn-secondary ${TOUCH}`}>
          {r.back}
        </Link>
      </div>
    </form>
  );
}
