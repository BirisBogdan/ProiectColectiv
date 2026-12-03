// Mock of features/dorm/queries/reports.ts (TODO-46).

import {
  DEMO_DORM,
  isDemoDormAdmin,
  latency,
  newId,
  readSession,
  readState,
  writeState,
} from "./store";
import { roomOf } from "./dorm";
import type {
  AttachPhotoError,
  CreateReportError,
  MaintenanceReport,
  NewReport,
  QueryResult,
  ReportStatus,
  SetReportStatusError,
} from "./types";

export const MAX_REPORTS_PER_DAY = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // the maintenance-photos bucket limit
const DAY_MS = 24 * 60 * 60_000;

/** sent → in_progress → resolved, and sent → resolved; never backwards (set_report_status). */
export const REPORT_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  sent: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: [],
};

/** The report without its author's email, which the UI never receives. */
function strip(report: MaintenanceReport & { email: string }): MaintenanceReport {
  const copy: Partial<typeof report> = { ...report };
  delete copy.email;
  return copy as MaintenanceReport;
}

function byNewest(a: MaintenanceReport, b: MaintenanceReport) {
  return b.createdAt.localeCompare(a.createdAt);
}

/** Uploads the photo of a report and attaches it. Used by createReport and by "Reîncearcă". */
export async function attachReportPhoto(
  reportId: string,
  photo: Blob,
): Promise<QueryResult<{ photoPath: string }, AttachPhotoError>> {
  await latency(400);
  if (photo.size > MAX_PHOTO_BYTES) return { ok: false, error: "too_large" };
  const session = readSession();
  const state = readState();
  const report = state.reports.find(
    (candidate) => candidate.id === reportId && candidate.email === session?.email,
  );
  if (!report) return { ok: false, error: "failed" };
  const photoPath = `${DEMO_DORM.id}/${reportId}.jpg`;
  writeState({
    ...state,
    reports: state.reports.map((candidate) =>
      candidate === report ? { ...candidate, photoPath } : candidate,
    ),
  });
  return { ok: true, data: { photoPath } };
}

/**
 * Creates the report, then uploads and attaches the photo. A failed photo does not undo the
 * report: the result says so, and the page offers to try the photo again.
 */
export async function createReport(
  input: NewReport,
  photo: Blob | null,
  now = new Date(),
): Promise<
  QueryResult<{ report: MaintenanceReport; photoError: AttachPhotoError | null }, CreateReportError>
> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return { ok: false, error: "not_member" };
  const description = input.description.trim();
  const location = input.inMyRoom ? null : input.location?.trim() || null;
  if (description.length < 10 || description.length > 1000 || (location?.length ?? 0) > 200) {
    return { ok: false, error: "invalid" };
  }
  const today = state.reports.filter(
    (report) =>
      report.email === session.email &&
      now.getTime() - new Date(report.createdAt).getTime() < DAY_MS,
  );
  if (today.length >= MAX_REPORTS_PER_DAY) return { ok: false, error: "too_many_reports" };

  const report = {
    id: newId("report"),
    email: session.email,
    category: input.category,
    description,
    location,
    roomNumber: input.inMyRoom ? room.number : null,
    photoPath: null,
    status: "sent" as const,
    createdAt: now.toISOString(),
    statusChangedAt: now.toISOString(),
  };
  writeState({ ...state, reports: [...state.reports, report] });

  if (!photo) return { ok: true, data: { report: strip(report), photoError: null } };
  const attached = await attachReportPhoto(report.id, photo);
  return attached.ok
    ? { ok: true, data: { report: { ...strip(report), ...attached.data }, photoError: null } }
    : { ok: true, data: { report: strip(report), photoError: attached.error } };
}

/** The user's own reports, newest first. */
export async function getMyReports(): Promise<MaintenanceReport[]> {
  await latency();
  const session = readSession();
  if (!session) return [];
  return readState()
    .reports.filter((report) => report.email === session.email)
    .map(strip)
    .sort(byNewest);
}

/** Every report of the dorm, for its dorm_admin; null for anyone else. */
export async function getDormReports(): Promise<MaintenanceReport[] | null> {
  await latency();
  const session = readSession();
  if (!session || !isDemoDormAdmin(session.email)) return null;
  return readState().reports.map(strip).sort(byNewest);
}

export async function setReportStatus(
  reportId: string,
  status: ReportStatus,
  now = new Date(),
): Promise<QueryResult<null, SetReportStatusError>> {
  await latency();
  const session = readSession();
  if (!session || !isDemoDormAdmin(session.email)) return { ok: false, error: "not_dorm_admin" };
  const state = readState();
  const report = state.reports.find((candidate) => candidate.id === reportId);
  if (!report) return { ok: false, error: "failed" };
  if (!REPORT_TRANSITIONS[report.status].includes(status)) {
    return { ok: false, error: "invalid_transition" };
  }
  writeState({
    ...state,
    reports: state.reports.map((candidate) =>
      candidate === report
        ? { ...candidate, status, statusChangedAt: now.toISOString() }
        : candidate,
    ),
  });
  return { ok: true, data: null };
}
