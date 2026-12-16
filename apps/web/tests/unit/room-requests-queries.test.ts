import { describe, expect, it } from "vitest";
import {
  CANCEL_ROOM_REQUEST_ERRORS,
  DECIDE_ROOM_REQUEST_ERRORS,
  ROOM_REQUEST_ERRORS,
  approveRoomRequest,
  cancelApprovedRoomRequest,
  cancelMyRoomRequest,
  createRoomRequest,
  getAdminRoomRequests,
  getMyRoomRequests,
  markMyRoomRequestsSeen,
  rejectRoomRequest,
} from "@/features/rooms/queries/requests";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-69: unit tests for the student room request wrappers against a fake Supabase client.
// Database validation rules, GiST overlap protection and RLS are covered by
// supabase/tests/room_requests.test.sql. The faculty admin's wrappers (TODO-70) are at the end;
// their rules are in supabase/tests/room_request_decisions.test.sql.

type Answer = { data: unknown; error: { code?: string; message: string } | null };

function fakeClient(
  answer: (name: string) => Answer,
): { client: SessionBrowserSupabase; calls: Array<[string, unknown]> } {
  const calls: Array<[string, unknown]> = [];
  const client = {
    rpc: async (name: string, args?: unknown) => {
      calls.push([name, args]);
      return answer(name);
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

const ok = (data: unknown): Answer => ({ data, error: null });
const raised = (message: string): Answer => ({ data: null, error: { code: "P0001", message } });

const sampleRow = {
  id: "req-1",
  room_id: "c-510",
  room_code: "C510",
  building_name: "Clădirea Centrală",
  faculty_id: "FMI",
  starts_at: "2026-12-18T14:00:00+00:00",
  ends_at: "2026-12-18T16:00:00+00:00",
  attendees: 20,
  reason: "Pregătire pentru concursul de algoritmică ACM, grupa 211.",
  status: "pending",
  effective_status: "pending",
  decision_note: null,
  decided_at: null,
  student_seen_at: null,
  created_at: "2026-12-15T10:00:00+00:00",
};

describe("room request queries (student)", () => {
  it("createRoomRequest passes parameters and maps the returned row", async () => {
    const { client, calls } = fakeClient(() => ok([sampleRow]));
    const result = await createRoomRequest(
      {
        roomId: "c-510",
        startsAt: sampleRow.starts_at,
        endsAt: sampleRow.ends_at,
        attendees: 20,
        reason: sampleRow.reason,
      },
      client,
    );

    expect(result).toEqual({
      ok: true,
      data: {
        id: "req-1",
        roomId: "c-510",
        roomCode: "C510",
        buildingName: "Clădirea Centrală",
        facultyId: "FMI",
        startsAt: sampleRow.starts_at,
        endsAt: sampleRow.ends_at,
        attendees: 20,
        reason: sampleRow.reason,
        status: "pending",
        decisionNote: null,
        decidedAt: null,
        studentSeenAt: null,
        createdAt: sampleRow.created_at,
      },
    });
    expect(calls).toEqual([
      [
        "create_room_request",
        {
          p_room_id: "c-510",
          p_starts_at: sampleRow.starts_at,
          p_ends_at: sampleRow.ends_at,
          p_attendees: 20,
          p_reason: sampleRow.reason,
        },
      ],
    ]);
  });

  it("createRoomRequest maps every known P0001 error and falls back to failed", async () => {
    for (const key of ROOM_REQUEST_ERRORS) {
      const { client } = fakeClient(() => raised(key));
      const result = await createRoomRequest(
        {
          roomId: "c-510",
          startsAt: sampleRow.starts_at,
          endsAt: sampleRow.ends_at,
          attendees: 10,
          reason: sampleRow.reason,
        },
        client,
      );
      expect(result).toEqual({ ok: false, error: key });
    }

    const { client } = fakeClient(() => raised("unexpected_error"));
    expect(
      await createRoomRequest(
        {
          roomId: "c-510",
          startsAt: sampleRow.starts_at,
          endsAt: sampleRow.ends_at,
          attendees: 10,
          reason: sampleRow.reason,
        },
        client,
      ),
    ).toEqual({ ok: false, error: "failed" });
  });

  it("cancelMyRoomRequest maps known errors and succeeds with ok: true", async () => {
    const { client: okClient, calls } = fakeClient(() => ok(null));
    expect(await cancelMyRoomRequest("req-1", okClient)).toEqual({ ok: true, data: null });
    expect(calls).toEqual([["cancel_my_room_request", { p_id: "req-1" }]]);

    for (const key of CANCEL_ROOM_REQUEST_ERRORS) {
      const { client } = fakeClient(() => raised(key));
      expect(await cancelMyRoomRequest("req-1", client)).toEqual({ ok: false, error: key });
    }

    const { client: unknownClient } = fakeClient(() => ({
      data: null,
      error: { code: "50000", message: "boom" },
    }));
    expect(await cancelMyRoomRequest("req-1", unknownClient)).toEqual({
      ok: false,
      error: "failed",
    });
  });

  it("getMyRoomRequests uses effective_status (including expired)", async () => {
    const { client } = fakeClient(() =>
      ok([
        {
          ...sampleRow,
          status: "pending",
          effective_status: "expired",
        },
      ]),
    );
    const list = await getMyRoomRequests(client);
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("expired");
  });

  it("getMyRoomRequests throws on database error", async () => {
    const { client } = fakeClient(() => ({ data: null, error: { message: "boom" } }));
    await expect(getMyRoomRequests(client)).rejects.toThrow("getMyRoomRequests: boom");
  });

  it("markMyRoomRequestsSeen calls the RPC and throws on error", async () => {
    const { client, calls } = fakeClient(() => ok(null));
    await markMyRoomRequestsSeen(client);
    expect(calls).toEqual([["mark_my_room_requests_seen", undefined]]);

    const { client: failClient } = fakeClient(() => ({ data: null, error: { message: "nope" } }));
    await expect(markMyRoomRequestsSeen(failClient)).rejects.toThrow(
      "markMyRoomRequestsSeen: nope",
    );
  });

  it("createRoomRequest returns failed on empty response or non-P0001 error", async () => {
    const input = {
      roomId: "c-510",
      startsAt: sampleRow.starts_at,
      endsAt: sampleRow.ends_at,
      attendees: 10,
      reason: sampleRow.reason,
    };

    const { client: emptyClient } = fakeClient(() => ok([]));
    expect(await createRoomRequest(input, emptyClient)).toEqual({ ok: false, error: "failed" });

    const { client: sqlErrClient } = fakeClient(() => ({
      data: null,
      error: { code: "42501", message: "too_soon" },
    }));
    expect(await createRoomRequest(input, sqlErrClient)).toEqual({ ok: false, error: "failed" });
  });

  it("getMyRoomRequests handles empty/null data and maps decision fields", async () => {
    const { client: nullClient } = fakeClient(() => ok(null));
    expect(await getMyRoomRequests(nullClient)).toEqual([]);

    const { client: decidedClient } = fakeClient(() =>
      ok([
        {
          ...sampleRow,
          status: "approved",
          effective_status: "approved",
          decision_note: "Aprobat pentru concurs.",
          decided_at: "2026-12-15T12:00:00+00:00",
          student_seen_at: "2026-12-15T12:05:00+00:00",
        },
      ]),
    );
    expect(await getMyRoomRequests(decidedClient)).toEqual([
      {
        id: "req-1",
        roomId: "c-510",
        roomCode: "C510",
        buildingName: "Clădirea Centrală",
        facultyId: "FMI",
        startsAt: sampleRow.starts_at,
        endsAt: sampleRow.ends_at,
        attendees: 20,
        reason: sampleRow.reason,
        status: "approved",
        decisionNote: "Aprobat pentru concurs.",
        decidedAt: "2026-12-15T12:00:00+00:00",
        studentSeenAt: "2026-12-15T12:05:00+00:00",
        createdAt: sampleRow.created_at,
      },
    ]);
  });
});

describe("room request queries (faculty admin, TODO-70)", () => {
  const adminRow = {
    id: "req-1",
    room_id: "c-510",
    room_code: "C510",
    capacity: null,
    building_id: "fmi-central",
    building_name: "Clădirea Centrală",
    faculty_id: "FMI",
    student_name: "ana.pop",
    starts_at: sampleRow.starts_at,
    ends_at: sampleRow.ends_at,
    attendees: 20,
    reason: sampleRow.reason,
    status: "pending",
    effective_status: "expired",
    decision_note: null,
    decided_at: null,
    created_at: sampleRow.created_at,
    overlapping_pending: 1,
    schedule_unknown: true,
  };

  it("getAdminRoomRequests maps the rows and uses effective_status", async () => {
    const { client, calls } = fakeClient(() => ok([adminRow]));
    expect(await getAdminRoomRequests({}, client)).toEqual([
      {
        id: "req-1",
        roomId: "c-510",
        roomCode: "C510",
        capacity: null,
        buildingId: "fmi-central",
        buildingName: "Clădirea Centrală",
        facultyId: "FMI",
        studentName: "ana.pop",
        startsAt: sampleRow.starts_at,
        endsAt: sampleRow.ends_at,
        attendees: 20,
        reason: sampleRow.reason,
        status: "expired",
        decisionNote: null,
        decidedAt: null,
        createdAt: sampleRow.created_at,
        overlappingPending: 1,
        scheduleUnknown: true,
      },
    ]);
    expect(calls).toEqual([["admin_room_requests", {}]]);
  });

  it("getAdminRoomRequests sends only the filters that are set", async () => {
    const { client, calls } = fakeClient(() => ok([]));
    await getAdminRoomRequests({ status: "pending", from: sampleRow.starts_at, to: null }, client);
    expect(calls).toEqual([
      ["admin_room_requests", { p_status: "pending", p_from: sampleRow.starts_at }],
    ]);
  });

  it("getAdminRoomRequests is null for a non-admin and throws on a real failure", async () => {
    for (const key of ["not_faculty_admin", "not_signed_in"]) {
      expect(await getAdminRoomRequests({}, fakeClient(() => raised(key)).client)).toBeNull();
    }
    const { client } = fakeClient(() => ({ data: null, error: { message: "boom" } }));
    await expect(getAdminRoomRequests({}, client)).rejects.toThrow("getAdminRoomRequests: boom");
  });

  it("the decisions call their function and report the automatic rejections", async () => {
    const { client, calls } = fakeClient((name) => ok(name === "approve_room_request" ? 2 : null));
    expect(await approveRoomRequest("req-1", null, client)).toEqual({
      ok: true,
      data: { autoRejected: 2 },
    });
    await approveRoomRequest("req-1", "Cheia e la portar.", client);
    expect(await rejectRoomRequest("req-1", "Sala e în renovare.", client)).toEqual({
      ok: true,
      data: { autoRejected: 0 },
    });
    expect(await cancelApprovedRoomRequest("req-1", "Altă ședință.", client)).toEqual({
      ok: true,
      data: { autoRejected: 0 },
    });
    expect(calls).toEqual([
      ["approve_room_request", { p_id: "req-1" }],
      ["approve_room_request", { p_id: "req-1", p_note: "Cheia e la portar." }],
      ["reject_room_request", { p_id: "req-1", p_note: "Sala e în renovare." }],
      ["cancel_approved_room_request", { p_id: "req-1", p_note: "Altă ședință." }],
    ]);
  });

  it("the decisions map every known refusal and fall back to failed", async () => {
    const decisions = [
      (client: SessionBrowserSupabase) => approveRoomRequest("req-1", null, client),
      (client: SessionBrowserSupabase) => rejectRoomRequest("req-1", "Motiv.", client),
      (client: SessionBrowserSupabase) => cancelApprovedRoomRequest("req-1", "Motiv.", client),
    ];
    for (const decide of decisions) {
      for (const key of DECIDE_ROOM_REQUEST_ERRORS) {
        expect(await decide(fakeClient(() => raised(key)).client)).toEqual({
          ok: false,
          error: key,
        });
      }
      expect(await decide(fakeClient(() => raised("new_key")).client)).toEqual({
        ok: false,
        error: "failed",
      });
      const { client } = fakeClient(() => ({
        data: null,
        error: { code: "23514", message: "room_taken" },
      }));
      expect(await decide(client)).toEqual({ ok: false, error: "failed" });
    }
  });
});
