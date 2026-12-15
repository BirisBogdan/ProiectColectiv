"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { isStudentEmail, loginPath } from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import {
  initialRequestValues,
  RoomRequestForm,
} from "@/features/rooms/components/RoomRequestForm";
import type { RoomDetail } from "@/features/rooms/types";
import { useMessages } from "@/lib/i18n/use-locale";

type RoomState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; code: string; capacity: number | null };

// TODO-73: /rooms/[id]/request. Needs a session: without one, to /login and back here.
// This check is in the browser only; proxy.ts guards the route with TODO-75, and the rule
// (only students, the 24 hours, the timetable, ...) is in create_room_request (TODO-69).
export function RoomRequestScreen() {
  const t = useMessages();
  const r = t.rooms.request;
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const session = useSession();
  const [room, setRoom] = useState<RoomState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  const start = searchParams.get("start");
  const end = searchParams.get("end");

  useEffect(() => {
    if (session !== null) return;
    const query = searchParams.toString();
    router.replace(
      loginPath(`/rooms/${encodeURIComponent(id)}/request${query ? `?${query}` : ""}`),
    );
  }, [session, id, searchParams, router]);

  useEffect(() => {
    const request = new AbortController();
    fetch(`/api/rooms/${encodeURIComponent(id)}`, { cache: "no-store", signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to fetch room");
        const detail: RoomDetail = await response.json();
        setRoom({ status: "ready", code: detail.room.code, capacity: detail.room.capacity });
      })
      .catch(() => {
        if (!request.signal.aborted) setRoom({ status: "error" });
      });
    return () => request.abort();
  }, [id, attempt]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <Link href={`/rooms/${encodeURIComponent(id)}`} className="link text-sm">
          {r.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {r.title(room.status === "ready" ? room.code : id.toUpperCase())}
        </h1>
        <p className="text-sm text-fg-muted">{r.intro}</p>
      </div>

      {room.status === "error" && (
        <div role="alert" className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm text-fg-muted">{r.error}</p>
          <button
            type="button"
            onClick={() => {
              setRoom({ status: "loading" });
              setAttempt((value) => value + 1);
            }}
            className="btn-secondary"
          >
            {t.rooms.retry}
          </button>
        </div>
      )}

      {(room.status === "loading" || !session) && room.status !== "error" && (
        <p role="status" className="note">
          {r.loading}
        </p>
      )}

      {/* A faculty_admin (or anyone else without a student address) answers requests, it does
          not send them; the hook of TODO-68 decides who has which address. */}
      {session && !isStudentEmail(session.email) && (
        <p className="panel px-4 py-4 text-sm text-fg-muted">{r.errors.not_student}</p>
      )}

      {session && isStudentEmail(session.email) && room.status === "ready" && (
        <RoomRequestForm
          roomId={id}
          roomCode={room.code}
          capacity={room.capacity}
          initial={initialRequestValues(start, end)}
        />
      )}
    </div>
  );
}
