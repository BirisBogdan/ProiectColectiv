"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { bucharestDate, bucharestTime, formatDay } from "@/features/dorm/lib/time";
import { useSession } from "@/features/dorm/use-session";
import { RoomRequestStatusBadge } from "@/features/rooms/components/RoomRequestStatusBadge";
import {
  type CancelRoomRequestError,
  getMyRoomRequests,
  type RoomRequest,
} from "@/features/rooms/request-source";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

/** Still ahead and still alive: waiting for an answer or approved, and not over yet. */
export function isUpcoming(request: RoomRequest, now: Date): boolean {
  return (
    (request.status === "pending" || request.status === "approved") &&
    new Date(request.endsAt).getTime() > now.getTime()
  );
}

/** The upcoming ones first, soonest first; then the history, the most recent first. */
export function splitRequests(
  requests: RoomRequest[],
  now: Date,
): { upcoming: RoomRequest[]; history: RoomRequest[] } {
  const upcoming = requests
    .filter((request) => isUpcoming(request, now))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const history = requests
    .filter((request) => !isUpcoming(request, now))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt) || b.createdAt.localeCompare(a.createdAt));
  return { upcoming, history };
}

/** cancel_my_room_request: only `pending` or `approved`, and only before the start. */
export function canCancel(request: RoomRequest, now: Date): boolean {
  return (
    (request.status === "pending" || request.status === "approved") &&
    new Date(request.startsAt).getTime() > now.getTime()
  );
}

/** Decided by the admin and not seen yet: what the header badge counts. */
export function isUnseenDecision(request: RoomRequest): boolean {
  return request.decidedAt !== null && request.studentSeenAt === null;
}

export function unseenCount(requests: RoomRequest[]): number {
  return requests.filter(isUnseenDecision).length;
}

/** „joi, 17 dec., 16:00–18:00”, in Bucharest time. */
export function requestWhen(request: RoomRequest, locale: string, t: Messages): string {
  return t.rooms.myRequests.when(
    formatDay(bucharestDate(new Date(request.startsAt)), locale),
    bucharestTime(request.startsAt),
    bucharestTime(request.endsAt),
  );
}

const TOUCH = "min-h-11";

function RequestItem({
  request,
  now,
  isNew,
  onCancel,
}: {
  request: RoomRequest;
  now: Date;
  isNew: boolean;
  onCancel: (id: string) => Promise<CancelRoomRequestError | null>;
}) {
  const t = useMessages();
  const m = t.rooms.myRequests;
  const locale = useLocale();
  const when = requestWhen(request, locale, t);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<CancelRoomRequestError | null>(null);
  const noRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) noRef.current?.focus();
  }, [confirming]);

  async function cancel() {
    setPending(true);
    setError(null);
    const failure = await onCancel(request.id);
    setPending(false);
    if (failure) setError(failure);
    else setConfirming(false);
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 space-y-0.5">
          <Link href={`/rooms/${encodeURIComponent(request.roomId)}`} className="link font-medium">
            {m.room(request.roomCode, request.buildingName)}
          </Link>
          <p className="text-sm">{when}</p>
          <p className="text-sm text-fg-muted">{m.attendees(request.attendees)}</p>
        </div>
        <div className="flex items-center gap-2">
          {isNew && (
            <span className="rounded-full bg-fg px-2 py-0.5 text-xs font-semibold text-canvas">
              {m.new}
            </span>
          )}
          <RoomRequestStatusBadge status={request.status} t={t} />
        </div>
      </div>

      {request.decisionNote && (
        <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-sm">
          <span className="font-semibold">{m.note}: </span>
          {request.decisionNote}
        </p>
      )}
      <details className="text-sm text-fg-muted">
        <summary className="cursor-pointer">{m.reason}</summary>
        <p className="mt-1 break-words">{request.reason}</p>
      </details>

      {canCancel(request, now) && !confirming && (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className={`btn-secondary ${TOUCH}`}
        >
          {m.cancel}
        </button>
      )}
      {confirming && (
        <div role="group" aria-label={m.cancel} className="space-y-2">
          <p className="text-sm">{m.confirmCancel(when)}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => void cancel()}
              className={`btn-primary ${TOUCH}`}
            >
              {pending ? m.cancelling : m.confirmYes}
            </button>
            <button
              ref={noRef}
              type="button"
              onClick={() => setConfirming(false)}
              className={`btn-secondary ${TOUCH}`}
            >
              {m.confirmNo}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="error-text">
          {m.cancelErrors[error]}
        </p>
      )}
    </li>
  );
}

/** "Cererile mele": upcoming requests first, then the history, each with status and note. */
export function MyRoomRequests({
  requests,
  now,
  newIds,
  onCancel,
}: {
  requests: RoomRequest[];
  now: Date;
  /** Decisions the student had not seen before opening the page: marked „Nou”. */
  newIds: ReadonlySet<string>;
  onCancel: (id: string) => Promise<CancelRoomRequestError | null>;
}) {
  const t = useMessages();
  const m = t.rooms.myRequests;
  const { upcoming, history } = splitRequests(requests, now);

  if (requests.length === 0) {
    return (
      <div className="panel space-y-3 px-4 py-4">
        <p className="text-sm text-fg-muted">{m.empty}</p>
        <Link href="/rooms" className={`btn-primary inline-flex ${TOUCH} items-center`}>
          {m.findRoom}
        </Link>
      </div>
    );
  }

  const list = (items: RoomRequest[]) => (
    <ul className="panel divide-y divide-line">
      {items.map((request) => (
        <RequestItem
          key={request.id}
          request={request}
          now={now}
          isNew={newIds.has(request.id)}
          onCancel={onCancel}
        />
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      <section aria-labelledby="requests-upcoming" className="space-y-3">
        <h2 id="requests-upcoming" className="text-sm font-semibold">
          {m.upcoming}
        </h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-fg-muted">{m.emptyUpcoming}</p>
        ) : (
          list(upcoming)
        )}
      </section>
      {history.length > 0 && (
        <section aria-labelledby="requests-history" className="space-y-3">
          <h2 id="requests-history" className="text-sm font-semibold">
            {m.history}
          </h2>
          {list(history)}
        </section>
      )}
    </div>
  );
}

/** The next live request of mine for this room, if any: the soonest pending or approved one. */
export function myNextRequestFor(
  requests: RoomRequest[],
  roomId: string,
  now: Date,
): RoomRequest | null {
  return splitRequests(requests, now).upcoming.find((request) => request.roomId === roomId) ?? null;
}

/** On /rooms/[id]: „Ai o cerere în așteptare pentru joi, 16:00–18:00.” Nothing otherwise. */
export function MyRequestForRoom({ roomId }: { roomId: string }) {
  const t = useMessages();
  const locale = useLocale();
  const session = useSession();
  const [request, setRequest] = useState<RoomRequest | null>(null);

  useEffect(() => {
    if (!session) return;
    let disposed = false;
    getMyRoomRequests()
      .then((requests) => !disposed && setRequest(myNextRequestFor(requests, roomId, new Date())))
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [roomId, session]);

  if (!session || !request || (request.status !== "pending" && request.status !== "approved")) {
    return null;
  }
  const when = requestWhen(request, locale, t);
  return (
    <p className="text-sm">
      {t.rooms.myRequests.onRoom[request.status](when)}{" "}
      <Link href="/rooms/requests" className="link">
        {t.rooms.myRequests.onRoomLink}
      </Link>
    </p>
  );
}
