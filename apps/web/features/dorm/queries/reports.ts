import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type {
  AttachPhotoError,
  CreateReportError,
  MaintenanceReport,
  NewReport,
  QueryResult,
  ReportCategory,
  ReportStatus,
  SetReportStatusError,
} from "../types";
import { dormError } from "./errors";

// TODO-46: maintenance reports. Who may do what lives in the database (migration
// maintenance_reports, and the policies of the private bucket maintenance-photos); these
// wrappers type the results and run the three steps of a report with a photo. Same names and
// results as ../mock/reports.ts.

export const PHOTO_BUCKET = "maintenance-photos";
/** The bucket's limit; checked here too, so a big photo fails before the upload. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const REPORT_COLUMNS =
  "id, category, description, location, photo_path, status, created_at, status_changed_at, dorm_rooms(number)";

type ReportRow = {
  id: string;
  category: string;
  description: string;
  location: string | null;
  photo_path: string | null;
  status: string;
  created_at: string;
  status_changed_at: string;
  dorm_rooms: { number: string } | null;
};

function toReport(row: ReportRow): MaintenanceReport {
  return {
    id: row.id,
    category: row.category as ReportCategory,
    description: row.description,
    location: row.location,
    roomNumber: row.dorm_rooms?.number ?? null,
    photoPath: row.photo_path,
    status: row.status as ReportStatus,
    createdAt: row.created_at,
    statusChangedAt: row.status_changed_at,
  };
}

/** Where a report's photo lives in the bucket: the only path its policies accept. */
export function reportPhotoPath(dormId: string, reportId: string): string {
  return `${dormId}/${reportId}.jpg`;
}

/**
 * Uploads the photo of a report and attaches it. Used by createReport and by "Reîncearcă".
 * EXIF must already be stripped (features/dorm/lib/resize-image.ts, TODO-53).
 */
export async function attachReportPhoto(
  reportId: string,
  photo: Blob,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ photoPath: string }, AttachPhotoError>> {
  if (photo.size > MAX_PHOTO_BYTES) return { ok: false, error: "too_large" };

  const { data: report, error: readError } = await supabase
    .from("maintenance_reports")
    .select("dorm_id")
    .eq("id", reportId)
    .maybeSingle();
  if (readError || !report) return { ok: false, error: "failed" };

  const path = reportPhotoPath(report.dorm_id, reportId);
  const { error: uploadError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, photo, { contentType: photo.type || "image/jpeg", upsert: true });
  if (uploadError) return { ok: false, error: "failed" };

  const { error } = await supabase.rpc("attach_report_photo", {
    p_report_id: reportId,
    p_path: path,
  });
  if (error) return { ok: false, error: "failed" };
  return { ok: true, data: { photoPath: path } };
}

/**
 * Creates the report, then uploads and attaches the photo. A failed photo does not undo the
 * report: the result says so, and the page offers to try the photo again.
 */
export async function createReport(
  input: NewReport,
  photo: Blob | null,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<
  QueryResult<{ report: MaintenanceReport; photoError: AttachPhotoError | null }, CreateReportError>
> {
  const { data, error } = await supabase.rpc("create_maintenance_report", {
    p_category: input.category,
    p_description: input.description,
    p_location: input.inMyRoom ? undefined : (input.location ?? undefined),
    p_in_my_room: input.inMyRoom,
  });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_member", "invalid", "too_many_reports"] as const),
    };
  }
  const row = data?.[0];
  if (!row) return { ok: false, error: "failed" };
  const report = toReport({
    ...row,
    dorm_rooms: row.room_number ? { number: row.room_number } : null,
  });

  if (!photo) return { ok: true, data: { report, photoError: null } };
  const attached = await attachReportPhoto(report.id, photo, supabase);
  return attached.ok
    ? { ok: true, data: { report: { ...report, ...attached.data }, photoError: null } }
    : { ok: true, data: { report, photoError: attached.error } };
}

/** The signed-in user's own reports, newest first. */
export async function getMyReports(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<MaintenanceReport[]> {
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims.sub;
  if (!userId) return [];
  const { data, error } = await supabase
    .from("maintenance_reports")
    .select(REPORT_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`getMyReports: ${error.message}`);
  return (data ?? []).map(toReport);
}

/** Every report of the dorms the caller manages (dorm_admin), newest first; null for others. */
export async function getDormReports(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<MaintenanceReport[] | null> {
  const { data: roles, error: rolesError } = await supabase
    .from("user_roles")
    .select("dorm_id")
    .eq("role", "dorm_admin");
  if (rolesError) throw new Error(`getDormReports: ${rolesError.message}`);
  const dormIds = (roles ?? []).flatMap((role) => (role.dorm_id ? [role.dorm_id] : []));
  if (dormIds.length === 0) return null;

  const { data, error } = await supabase
    .from("maintenance_reports")
    .select(REPORT_COLUMNS)
    .in("dorm_id", dormIds)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`getDormReports: ${error.message}`);
  return (data ?? []).map(toReport);
}

/** dorm_admin only: sent -> in_progress -> resolved, or sent -> resolved. */
export async function setReportStatus(
  reportId: string,
  status: ReportStatus,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, SetReportStatusError>> {
  const { error } = await supabase.rpc("set_report_status", {
    p_report_id: reportId,
    p_status: status,
  });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_dorm_admin", "invalid_transition"] as const),
    };
  }
  return { ok: true, data: null };
}
