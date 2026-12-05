import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import {
  MACHINE_LIST_ERRORS,
  type MachineIssueError,
  type MachineIssueKind,
  type MachineKind,
  type MachineListError,
  type MachineStatusValue,
  type QueryResult,
  type SetMachineStatusError,
} from "../types";
import { dormError } from "./errors";

// TODO-45: typed wrappers for the machine status functions of migration
// laundry_machine_issues. Same signatures as ../mock/laundry.ts for the three the pages call,
// so the pages switch without changes. The rules (who may, what gets cancelled) live in SQL.

/** Reports a problem with a machine of the caller's dorm; one open report per person and machine. */
export async function reportMachineIssue(
  machineId: string,
  kind: MachineIssueKind,
  note: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, MachineIssueError>> {
  const { error } = await supabase.rpc("report_machine_issue", {
    p_machine_id: machineId,
    p_kind: kind,
    p_note: note,
  });
  if (error) return { ok: false, error: dormError(error, ["already_reported", "not_member"]) };
  return { ok: true, data: null };
}

/**
 * How many future bookings taking the machine out of service would cancel, for the
 * dorm_admin's confirmation. Throws for anyone else: the page only asks as dorm_admin.
 */
export async function countFutureBookings(
  machineId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<number> {
  const { data, error } = await supabase.rpc("count_future_bookings", {
    p_machine_id: machineId,
  });
  if (error) throw new Error(`countFutureBookings: ${error.message}`);
  return data ?? 0;
}

/**
 * dorm_admin only. Out of order or retired cancels the machine's future bookings (their owners
 * see cancel_reason 'machine_out_of_order'); working closes its open reports.
 */
export async function setMachineStatus(
  machineId: string,
  status: MachineStatusValue,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, SetMachineStatusError>> {
  const { error } = await supabase.rpc("set_machine_status", {
    p_machine_id: machineId,
    p_status: status,
  });
  if (error) return { ok: false, error: dormError(error, ["not_dorm_admin"]) };
  return { ok: true, data: null };
}

/** dorm_admin only: adds a machine to the dorm they administer. Returns its id. */
export async function addLaundryMachine(
  label: string,
  kind: MachineKind,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ id: string }, MachineListError>> {
  const { data, error } = await supabase.rpc("add_laundry_machine", {
    p_label: label,
    p_kind: kind,
  });
  if (error) return { ok: false, error: dormError(error, MACHINE_LIST_ERRORS) };
  if (!data) return { ok: false, error: "failed" };
  return { ok: true, data: { id: data } };
}

/** dorm_admin only: renames a machine of their dorm. */
export async function renameLaundryMachine(
  machineId: string,
  label: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, Exclude<MachineListError, "invalid_kind">>> {
  const { error } = await supabase.rpc("rename_laundry_machine", {
    p_machine_id: machineId,
    p_label: label,
  });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_dorm_admin", "invalid_label", "label_taken"] as const),
    };
  }
  return { ok: true, data: null };
}
