import type { RecentReport, RoomReportKind } from "../types";

// Temporary in-memory storage for the demo, like checkins.ts: reports are lost on restart and
// are anonymous. The same rules are in the SQL function report_room_problem (TODO-36); the
// database replaces this when the app reads from Supabase (TODO-31, TODO-34).

export const REPORT_KINDS: readonly RoomReportKind[] = [
  "occupied",
  "projector",
  "outlets",
  "wrong_schedule",
  "other",
];

export const NOTE_MAX_LENGTH = 500;
// One report of a kind per room in this time. Without sign-in all reports are anonymous, so
// the limit is per room and kind for everyone together: a rough limit, until sign-in (backlog #08).
export const REPORT_LIMIT_WINDOW_MS = 30 * 60 * 1000;
// "occupied" is about right now, so it counts for a short time; the other kinds for longer.
export const OCCUPIED_REPORT_TTL_MS = 2 * 60 * 60 * 1000;
export const OTHER_REPORT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface StoredReport {
  id: string;
  roomId: string;
  kind: RoomReportKind;
  note: string | null;
  createdAt: number; // ms
}

// On globalThis for the same reason as the check-in store: every route bundle must see it.
const globalStore = globalThis as typeof globalThis & { __ubbReports?: StoredReport[] };

function store(): StoredReport[] {
  globalStore.__ubbReports ??= [];
  return globalStore.__ubbReports;
}

function ttl(kind: RoomReportKind): number {
  return kind === "occupied" ? OCCUPIED_REPORT_TTL_MS : OTHER_REPORT_TTL_MS;
}

function isKind(value: unknown): value is RoomReportKind {
  return REPORT_KINDS.some((kind) => kind === value);
}

export interface ReportInput {
  kind: RoomReportKind;
  note: string | null; // trimmed; null when empty
}

/** Checks the POST body `{ kind, note? }`. Returns null when it is not valid (400 in the API). */
export function parseReportBody(body: unknown): ReportInput | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { kind, note } = body as { kind?: unknown; note?: unknown };
  if (!isKind(kind)) return null;
  if (note === undefined || note === null) return { kind, note: null };
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  if (trimmed.length > NOTE_MAX_LENGTH) return null;
  return { kind, note: trimmed === "" ? null : trimmed };
}

export interface Report {
  id: string;
  roomId: string;
  kind: RoomReportKind;
  createdAt: string; // ISO 8601
}

/** Files a report, or returns null when the same kind was reported for this room in the last 30 minutes. */
export function addReport(roomId: string, input: ReportInput, now: Date): Report | null {
  const tooSoon = store().some(
    (r) =>
      r.roomId === roomId && r.kind === input.kind && r.createdAt > now.getTime() - REPORT_LIMIT_WINDOW_MS,
  );
  if (tooSoon) return null;

  const report: StoredReport = {
    id: crypto.randomUUID(),
    roomId,
    kind: input.kind,
    note: input.note,
    createdAt: now.getTime(),
  };
  // Old reports are dropped here so the store does not grow forever.
  const kept = store().filter((r) => r.createdAt + ttl(r.kind) > now.getTime());
  kept.push(report);
  globalStore.__ubbReports = kept;
  return { id: report.id, roomId, kind: report.kind, createdAt: new Date(report.createdAt).toISOString() };
}

/** Kinds with at least one report that still counts, in the order of REPORT_KINDS. */
export function recentReportsFor(roomId: string, now: Date): RecentReport[] {
  const result: RecentReport[] = [];
  for (const kind of REPORT_KINDS) {
    const count = store().filter(
      (r) => r.roomId === roomId && r.kind === kind && r.createdAt + ttl(kind) > now.getTime(),
    ).length;
    if (count > 0) result.push({ kind, count });
  }
  return result;
}

/** Tests only. */
export function resetReports(): void {
  globalStore.__ubbReports = [];
}
