import { describe, expect, it } from "vitest";
import {
  CANCEL_ROOM_REQUEST_ERRORS,
  ROOM_REQUEST_ERRORS,
  cancelMyRoomRequest,
  createRoomRequest,
  getMyRoomRequests,
  markMyRoomRequestsSeen,
} from "@/features/rooms/queries/requests";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-69: unit tests for the student room request wrappers against a fake Supabase client.
// Database validation rules, GiST overlap protection and RLS are covered by
// supabase/tests/room_requests.test.sql.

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
