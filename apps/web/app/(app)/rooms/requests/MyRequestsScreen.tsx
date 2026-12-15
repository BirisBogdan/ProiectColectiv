"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { isUnseenDecision, MyRoomRequests } from "@/features/rooms/components/MyRoomRequests";
import { REQUESTS_SEEN_EVENT } from "@/features/rooms/components/RequestsBadge";
import {
  cancelMyRoomRequest,
  type CancelRoomRequestError,
  getMyRoomRequests,
  markMyRoomRequestsSeen,
  ROOM_REQUESTS_DEMO,
  type RoomRequest,
} from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

type Loaded = { requests: RoomRequest[]; now: Date };

export function MyRequestsScreen() {
  const t = useMessages();
  const m = t.rooms.myRequests;
  const session = useSession();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  // Decisions not seen before this visit, kept for the visit so they stay marked „Nou”.
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    if (!session) return;
    let disposed = false;
    getMyRoomRequests()
      .then((requests) => {
        if (disposed) return;
        setData({ requests, now: new Date() });
        setFailed(false);
        const unseen = requests.filter(isUnseenDecision).map((request) => request.id);
        if (unseen.length === 0) return;
        setNewIds((current) => new Set([...current, ...unseen]));
        // Opening the page is seeing the answers: the header badge clears.
        void markMyRoomRequestsSeen()
          .then(() => window.dispatchEvent(new Event(REQUESTS_SEEN_EVENT)))
          .catch(() => {});
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [session, version]);

  async function cancel(id: string): Promise<CancelRoomRequestError | null> {
    setCancelledNotice(false);
    const result = await cancelMyRoomRequest(id).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    if (!result.ok) return result.error;
    setCancelledNotice(true);
    reload();
    return null;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link href="/rooms" className="link text-sm">
          {m.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{m.title}</h1>
        <p className="text-sm text-fg-muted">{m.intro}</p>
      </div>

      {session === null && (
        <p className="panel px-4 py-4 text-sm">
          {m.signIn}{" "}
          <Link href={loginPath("/rooms/requests")} className="link">
            {m.signInLink}
          </Link>
        </p>
      )}

      {session && failed && !data && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{m.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {m.retry}
          </button>
        </div>
      )}
      {session && !failed && !data && <p className="note">{m.loading}</p>}

      {cancelledNotice && (
        <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
          {m.cancelled}
        </p>
      )}
      {session && data && (
        <MyRoomRequests requests={data.requests} now={data.now} newIds={newIds} onCancel={cancel} />
      )}
      {ROOM_REQUESTS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
