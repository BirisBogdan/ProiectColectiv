"use client";

import { useCallback, useEffect, useState } from "react";
import { bucharestDate, bucharestTime, formatDateTime, formatDay } from "@/features/dorm/lib/time";
import {
  filterQueue,
  QUEUE_TABS,
  queueBuildings,
  requestWarnings,
  tabStatus,
  type QueueTab,
  type QueueWarning,
} from "@/features/admin/lib/queue";
import {
  addDemoRoomRequests,
  getAdminRoomRequests,
  ROOM_REQUESTS_DEMO,
  type AdminRoomRequest,
  type RoomRequestStatus,
} from "@/features/rooms/request-source";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";
import { RequestDecision, type DecisionOutcome } from "./RequestDecision";

const TOUCH = "min-h-11";

type Load =
  { status: "loading" } | { status: "error" } | { status: "ready"; rows: AdminRoomRequest[] };

const STATUS_STYLE: Record<RoomRequestStatus, string> = {
  pending: "border-amber-400/40 text-amber-300",
  approved: "border-free/40 text-free",
  rejected: "border-busy/40 text-busy",
  cancelled: "border-line-strong text-fg-muted",
  expired: "border-line-strong text-fg-subtle",
};

function warningText(warning: QueueWarning, t: Messages): string {
  const w = t.admin.requests.warnings;
  if (warning.kind === "overlapping") return w.overlapping(warning.count);
  return w[warning.kind];
}

/**
 * TODO-75: the requests for the rooms of my faculties. Tabs "În așteptare" (the default),
 * "Aprobate" and "Toate", a building and a day filter, and the answer on each request.
 * Built for the office's desktop, one column on a phone.
 */
export function RequestQueue() {
  const t = useMessages();
  const a = t.admin.requests;
  const locale = useLocale();
  const [tab, setTab] = useState<QueueTab>("pending");
  const [buildingId, setBuildingId] = useState("");
  const [day, setDay] = useState("");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [flash, setFlash] = useState<string[]>([]);

  const reload = useCallback(async (current: QueueTab) => {
    const rows = await getAdminRoomRequests({ status: tabStatus(current) }).catch(() => null);
    // null = not an admin (any more): the page itself checks the role, so here it is an error.
    setLoad(rows ? { status: "ready", rows } : { status: "error" });
  }, []);

  useEffect(() => {
    let live = true;
    void getAdminRoomRequests({ status: tabStatus(tab) })
      .catch(() => null)
      .then((rows) => {
        if (live) setLoad(rows ? { status: "ready", rows } : { status: "error" });
      });
    return () => {
      live = false;
    };
  }, [tab]);

  function onDecided(outcome: DecisionOutcome) {
    const done =
      outcome.kind === "approve"
        ? a.done.approved(outcome.roomCode)
        : outcome.kind === "reject"
          ? a.done.rejected(outcome.roomCode)
          : a.done.cancelled(outcome.roomCode);
    setFlash(outcome.autoRejected > 0 ? [done, a.autoRejected(outcome.autoRejected)] : [done]);
    void reload(tab);
  }

  const rows = load.status === "ready" ? load.rows : [];
  const shown = filterQueue(rows, { buildingId, day });
  const buildings = queueBuildings(rows);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div role="group" aria-label={a.tabsLabel} className="flex flex-wrap gap-2">
          {QUEUE_TABS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === tab}
              onClick={() => {
                if (option === tab) return;
                setTab(option);
                setLoad({ status: "loading" });
                setFlash([]);
              }}
              className={`btn-secondary ${TOUCH} aria-pressed:border-fg aria-pressed:bg-surface-3`}
            >
              {a.tabs[option]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:w-[28rem]">
          <label className="block space-y-1.5">
            <span className="field-label">{a.building}</span>
            <select
              value={buildingId}
              onChange={(event) => setBuildingId(event.target.value)}
              className={`field ${TOUCH}`}
            >
              <option value="">{a.allBuildings}</option>
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="field-label">{a.day}</span>
            <span className="flex gap-2">
              <input
                type="date"
                value={day}
                onChange={(event) => setDay(event.target.value)}
                className={`field ${TOUCH} min-w-0 flex-1`}
              />
              {day && (
                <button
                  type="button"
                  onClick={() => setDay("")}
                  className={`link ${TOUCH} shrink-0 text-sm`}
                >
                  {a.anyDay}
                </button>
              )}
            </span>
          </label>
        </div>
      </div>

      {flash.length > 0 && (
        <div role="status" className="panel space-y-1 border-free/40 px-4 py-3 text-sm">
          {flash.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      {load.status === "loading" && (
        <p role="status" className="note">
          {a.loading}
        </p>
      )}

      {load.status === "error" && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{a.error}</p>
          <button
            type="button"
            onClick={() => {
              setLoad({ status: "loading" });
              void reload(tab);
            }}
            className="btn-secondary"
          >
            {a.retry}
          </button>
        </div>
      )}

      {load.status === "ready" && (
        <>
          <p className="text-sm text-fg-muted">{a.count(shown.length)}</p>
          {shown.length === 0 ? (
            <div className="panel space-y-3 px-4 py-6 text-sm text-fg-muted">
              <p>{rows.length === 0 ? a.empty[tab] : a.emptyFiltered}</p>
              {ROOM_REQUESTS_DEMO && rows.length === 0 && tab !== "approved" && (
                <button
                  type="button"
                  onClick={() => {
                    addDemoRoomRequests();
                    setLoad({ status: "loading" });
                    void reload(tab);
                  }}
                  className={`btn-secondary ${TOUCH}`}
                >
                  {a.demoSeed}
                </button>
              )}
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {shown.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  locale={locale}
                  t={t}
                  onDecided={onDecided}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function RequestCard({
  request,
  locale,
  t,
  onDecided,
}: {
  request: AdminRoomRequest;
  locale: string;
  t: Messages;
  onDecided: (outcome: DecisionOutcome) => void;
}) {
  const a = t.admin.requests;
  const start = new Date(request.startsAt);
  const warnings = requestWarnings(request);
  const over = request.capacity !== null && request.attendees > request.capacity;
  return (
    <li className="panel space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">
            {request.roomCode}
            <span className="font-normal text-fg-muted"> · {request.buildingName}</span>
          </h2>
          <p className="text-sm">
            {formatDay(bucharestDate(start), locale)}, {bucharestTime(start)}–
            {bucharestTime(request.endsAt)}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[request.status]}`}
        >
          {a.status[request.status]}
        </span>
      </div>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
        <span className="font-medium text-fg">{request.studentName}</span>
        <span className={over ? "font-medium text-amber-300" : undefined}>
          {a.people(request.attendees, request.capacity)}
        </span>
        <span>{a.sentAt(formatDateTime(request.createdAt, locale))}</span>
      </p>

      <p className="text-sm break-words whitespace-pre-line">{request.reason}</p>

      {warnings.length > 0 && (
        <ul className="space-y-1">
          {warnings.map((warning) => (
            <li
              key={warning.kind}
              className="rounded-md border border-amber-400/40 px-2 py-1 text-xs text-amber-300"
            >
              {warningText(warning, t)}
            </li>
          ))}
        </ul>
      )}

      {request.decisionNote && (
        <p className="text-sm text-fg-muted">
          <span className="font-medium text-fg">{a.note}: </span>
          {request.decisionNote}
        </p>
      )}

      <RequestDecision request={request} onDecided={onDecided} />
    </li>
  );
}
