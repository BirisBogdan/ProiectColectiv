import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  MachineIssueError as MockMachineIssueError,
  MachineIssueKind as MockMachineIssueKind,
  SetMachineStatusError as MockSetMachineStatusError,
} from "@/features/dorm/mock/types";
import { getLaundryDay } from "@/features/dorm/queries/laundry";
import {
  addLaundryMachine,
  countFutureBookings,
  reportMachineIssue,
  renameLaundryMachine,
  setMachineStatus,
} from "@/features/dorm/queries/machines";
import type {
  MachineIssueError,
  MachineIssueKind,
  SetMachineStatusError,
} from "@/features/dorm/types";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-45: the machine status wrappers against a fake Supabase client (no network). Who may
// do what, the cancellations and the 3-reports rule are covered by
// supabase/tests/laundry_machines.test.sql.

type Answer = { data: unknown; error: { code?: string; message: string } | null };

function fakeClient(answer: (name: string) => Answer): {
  client: SessionBrowserSupabase;
  calls: string[];
} {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc ${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      return answer(name);
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

const ok = (data: unknown = null): Answer => ({ data, error: null });
const raised = (message: string): Answer => ({ data: null, error: { code: "P0001", message } });

describe("machine queries", () => {
  it("keep the shapes of the frontend mock, so MachineStatus.tsx switches without changes", () => {
    expectTypeOf<MachineIssueKind>().toEqualTypeOf<MockMachineIssueKind>();
    expectTypeOf<MachineIssueError>().toEqualTypeOf<MockMachineIssueError>();
    expectTypeOf<SetMachineStatusError>().toEqualTypeOf<MockSetMachineStatusError>();
  });

  it("reportMachineIssue sends the kind and the note", async () => {
    const { client, calls } = fakeClient(() => ok("issue-1"));
    expect(await reportMachineIssue("m-1", "leaking", "curge apă", client)).toEqual({
      ok: true,
      data: null,
    });
    expect(calls).toEqual([
      'rpc report_machine_issue {"p_machine_id":"m-1","p_kind":"leaking","p_note":"curge apă"}',
    ]);
  });

  it("reportMachineIssue turns the database errors into typed ones", async () => {
    for (const key of ["already_reported", "not_member"] as const) {
      const { client } = fakeClient(() => raised(key));
      expect(await reportMachineIssue("m-1", "not_working", "", client)).toEqual({
        ok: false,
        error: key,
      });
    }
    const { client } = fakeClient(() => ({
      data: null,
      error: { code: "23514", message: "violates check constraint" },
    }));
    expect(await reportMachineIssue("m-1", "other", "x".repeat(301), client)).toEqual({
      ok: false,
      error: "failed",
    });
  });

  it("countFutureBookings returns the number, and throws for a non-admin", async () => {
    expect(await countFutureBookings("m-1", fakeClient(() => ok(3)).client)).toBe(3);
    await expect(
      countFutureBookings("m-1", fakeClient(() => raised("not_dorm_admin")).client),
    ).rejects.toThrow("countFutureBookings: not_dorm_admin");
  });

  it("setMachineStatus sends the status and reports not_dorm_admin", async () => {
    const { client, calls } = fakeClient(() => ok(2));
    expect(await setMachineStatus("m-1", "out_of_order", client)).toEqual({ ok: true, data: null });
    expect(calls).toEqual([
      'rpc set_machine_status {"p_machine_id":"m-1","p_status":"out_of_order"}',
    ]);
    expect(
      await setMachineStatus("m-1", "working", fakeClient(() => raised("not_dorm_admin")).client),
    ).toEqual({ ok: false, error: "not_dorm_admin" });
  });

  it("addLaundryMachine returns the new id or the reason it was refused", async () => {
    expect(
      await addLaundryMachine("Mașina 4", "washer", fakeClient(() => ok("m-4")).client),
    ).toEqual({ ok: true, data: { id: "m-4" } });
    for (const key of ["not_dorm_admin", "invalid_label", "invalid_kind", "label_taken"] as const) {
      expect(
        await addLaundryMachine("Mașina 4", "washer", fakeClient(() => raised(key)).client),
      ).toEqual({ ok: false, error: key });
    }
  });

  it("renameLaundryMachine reports label_taken", async () => {
    const { client, calls } = fakeClient(() => raised("label_taken"));
    expect(await renameLaundryMachine("m-1", "Mașina 2", client)).toEqual({
      ok: false,
      error: "label_taken",
    });
    expect(calls).toEqual([
      'rpc rename_laundry_machine {"p_machine_id":"m-1","p_label":"Mașina 2"}',
    ]);
  });

  it("getLaundryDay passes the possibly_broken warning to the page", async () => {
    const row = (machine: string, possiblyBroken: boolean) => ({
      machine_id: machine,
      machine_label: machine,
      machine_kind: "washer",
      machine_status: "working",
      possibly_broken: possiblyBroken,
      starts_at: "2026-12-06T05:00:00Z",
      ends_at: "2026-12-06T06:30:00Z",
      state: "free",
      booking_id: null,
    });
    const { client } = fakeClient((name) =>
      name === "my_dorm_id" ? ok("dorm-1") : ok([row("m-1", true), row("m-2", false)]),
    );
    const result = await getLaundryDay("2026-12-06", client);
    expect(result.ok && result.data.map((day) => [day.machine.id, day.possiblyBroken])).toEqual([
      ["m-1", true],
      ["m-2", false],
    ]);
  });
});
