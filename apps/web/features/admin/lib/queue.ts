// The pure parts of the admin's request queue (TODO-75), so they can be tested without React:
// which status a tab asks for, the building and day filters, the warnings and the note rule.

import { bucharestDate } from "@/features/dorm/lib/time";
import {
  DECISION_NOTE_MIN,
  type AdminRoomRequest,
  type RoomRequestStatus,
} from "@/features/rooms/request-source";

export const QUEUE_TABS = ["pending", "approved", "all"] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

/** The status asked of admin_room_requests() for a tab; null = every status. */
export function tabStatus(tab: QueueTab): RoomRequestStatus | null {
  return tab === "all" ? null : tab;
}

export interface QueueFilters {
  /** "" = every building. */
  buildingId: string;
  /** "YYYY-MM-DD" in Bucharest; "" = any day. */
  day: string;
}

export function filterQueue(
  rows: readonly AdminRoomRequest[],
  { buildingId, day }: QueueFilters,
): AdminRoomRequest[] {
  return rows.filter(
    (row) =>
      (!buildingId || row.buildingId === buildingId) &&
      (!day || bucharestDate(new Date(row.startsAt)) === day),
  );
}

/** The buildings that appear in the rows, by name, for the building filter. */
export function queueBuildings(rows: readonly AdminRoomRequest[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const row of rows) if (row.buildingId) byId.set(row.buildingId, row.buildingName);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export type QueueWarning =
  { kind: "overlapping"; count: number } | { kind: "scheduleUnknown" } | { kind: "overCapacity" };

/** What the admin should know before deciding; only for a request that still waits. */
export function requestWarnings(row: AdminRoomRequest): QueueWarning[] {
  if (row.status !== "pending") return [];
  const warnings: QueueWarning[] = [];
  if (row.overlappingPending > 0)
    warnings.push({ kind: "overlapping", count: row.overlappingPending });
  if (row.scheduleUnknown) warnings.push({ kind: "scheduleUnknown" });
  if (row.capacity !== null && row.attendees > row.capacity)
    warnings.push({ kind: "overCapacity" });
  return warnings;
}

export type DecisionKind = "approve" | "reject" | "cancel";

/** Reject and cancel need a note of DECISION_NOTE_MIN characters; approve does not. */
export function decisionNoteMissing(kind: DecisionKind, note: string): boolean {
  return kind !== "approve" && note.trim().length < DECISION_NOTE_MIN;
}
