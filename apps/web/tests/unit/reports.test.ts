import { beforeEach, describe, expect, it } from "vitest";
import { GET as getRoom } from "@/app/api/rooms/[id]/route";
import { POST } from "@/app/api/rooms/[id]/reports/route";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { listRooms } from "@/features/rooms/server/list-rooms";
import {
  NOTE_MAX_LENGTH,
  OCCUPIED_REPORT_TTL_MS,
  OTHER_REPORT_TTL_MS,
  REPORT_LIMIT_WINDOW_MS,
  addReport,
  parseReportBody,
  recentReportsFor,
  resetReports,
} from "@/features/rooms/server/reports";
import type { RoomDetail } from "@/features/rooms/types";

const NOW = new Date("2026-11-02T10:30:00Z"); // Monday 12:30 in Romania
const MINUTE = 60 * 1000;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function post(roomId: string, body: unknown) {
  return POST(
    new Request(`http://localhost/api/rooms/${roomId}/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    params(roomId),
  );
}

beforeEach(() => {
  resetReports();
});

describe("parseReportBody", () => {
  it("accepts a kind without a note", () => {
    expect(parseReportBody({ kind: "projector" })).toEqual({ kind: "projector", note: null });
  });

  it("trims the note and turns an empty one into null", () => {
    expect(parseReportBody({ kind: "other", note: "  Nu merge  " })).toEqual({ kind: "other", note: "Nu merge" });
    expect(parseReportBody({ kind: "other", note: "   " })).toEqual({ kind: "other", note: null });
    expect(parseReportBody({ kind: "other", note: null })).toEqual({ kind: "other", note: null });
  });

  it("accepts every kind of the contract", () => {
    for (const kind of ["occupied", "projector", "outlets", "wrong_schedule", "other"]) {
      expect(parseReportBody({ kind })).not.toBeNull();
    }
  });

  it("accepts a note of exactly 500 characters but not 501", () => {
    expect(parseReportBody({ kind: "other", note: "x".repeat(NOTE_MAX_LENGTH) })).not.toBeNull();
    expect(parseReportBody({ kind: "other", note: "x".repeat(NOTE_MAX_LENGTH + 1) })).toBeNull();
  });

  it.each([
    ["no body", null],
    ["an array", []],
    ["a string", "projector"],
    ["no kind", {}],
    ["an unknown kind", { kind: "zgomot" }],
    ["a kind that is not a string", { kind: 3 }],
    ["a note that is not a string", { kind: "other", note: 5 }],
  ])("refuses %s", (_name, body) => {
    expect(parseReportBody(body)).toBeNull();
  });
});

describe("addReport and the 30 minute limit", () => {
  const projector = { kind: "projector", note: null } as const;

  it("returns the report with a unique id", () => {
    const a = addReport("c-510", projector, NOW)!;
    const b = addReport("c-512", projector, NOW)!;
    expect(a.id).not.toBe(b.id);
    expect(a).toEqual({ id: a.id, roomId: "c-510", kind: "projector", createdAt: NOW.toISOString() });
  });

  it("refuses the same kind for the same room within 30 minutes, but not at exactly 30", () => {
    expect(addReport("c-510", projector, NOW)).not.toBeNull();
    expect(addReport("c-510", projector, at(REPORT_LIMIT_WINDOW_MS - MINUTE))).toBeNull();
    expect(addReport("c-510", projector, at(REPORT_LIMIT_WINDOW_MS))).not.toBeNull();
  });

  it("does not count a refused report as a report", () => {
    addReport("c-510", projector, NOW);
    addReport("c-510", projector, at(MINUTE));
    expect(recentReportsFor("c-510", at(2 * MINUTE))).toEqual([{ kind: "projector", count: 1 }]);
  });

  it("lets another kind or another room through", () => {
    addReport("c-510", projector, NOW);
    expect(addReport("c-510", { kind: "outlets", note: null }, NOW)).not.toBeNull();
    expect(addReport("c-512", projector, NOW)).not.toBeNull();
  });
});

describe("recentReportsFor", () => {
  it("is empty for a room without reports", () => {
    expect(recentReportsFor("c-510", NOW)).toEqual([]);
  });

  it("counts per kind, in the order of the contract, and keeps rooms separate", () => {
    addReport("c-510", { kind: "other", note: null }, NOW);
    addReport("c-510", { kind: "projector", note: null }, NOW);
    addReport("c-510", { kind: "projector", note: null }, at(REPORT_LIMIT_WINDOW_MS));
    addReport("c-512", { kind: "outlets", note: null }, NOW);
    const later = at(REPORT_LIMIT_WINDOW_MS);
    expect(recentReportsFor("c-510", later)).toEqual([
      { kind: "projector", count: 2 },
      { kind: "other", count: 1 },
    ]);
    expect(recentReportsFor("c-512", later)).toEqual([{ kind: "outlets", count: 1 }]);
  });

  it("counts 'occupied' for 2 hours and the other kinds for 14 days", () => {
    addReport("c-510", { kind: "occupied", note: null }, NOW);
    addReport("c-510", { kind: "wrong_schedule", note: null }, NOW);
    const justBefore = at(OCCUPIED_REPORT_TTL_MS - MINUTE);
    expect(recentReportsFor("c-510", justBefore).map((r) => r.kind)).toEqual(["occupied", "wrong_schedule"]);
    expect(recentReportsFor("c-510", at(OCCUPIED_REPORT_TTL_MS)).map((r) => r.kind)).toEqual(["wrong_schedule"]);
    expect(recentReportsFor("c-510", at(OTHER_REPORT_TTL_MS - MINUTE))).toHaveLength(1);
    expect(recentReportsFor("c-510", at(OTHER_REPORT_TTL_MS))).toEqual([]);
  });
});

describe("POST /api/rooms/[id]/reports", () => {
  it("answers 201 with the report", async () => {
    const response = await post("c-510", { kind: "projector", note: "Nu merge" });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ roomId: "c-510", kind: "projector" });
    expect(typeof body.id).toBe("string");
    expect(Object.keys(body).sort()).toEqual(["createdAt", "id", "kind", "roomId"]); // never the note
  });

  it("answers 404 for an unknown room, before looking at the body", async () => {
    const response = await post("nu-exista", "not json");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Room not found" });
  });

  it.each([
    ["a body that is not JSON", "not json"],
    ["an unknown kind", { kind: "zgomot" }],
    ["a note over 500 characters", { kind: "other", note: "x".repeat(501) }],
  ])("answers 400 for %s", async (_name, body) => {
    const response = await post("c-510", body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid report" });
  });

  it("answers 429 for the same report again", async () => {
    expect((await post("c-510", { kind: "projector" })).status).toBe(201);
    const again = await post("c-510", { kind: "projector" });
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: "Too many reports" });
  });

  it("shows the report in GET /api/rooms/[id]", async () => {
    await post("c-510", { kind: "projector" });
    const detail = (await (await getRoom(new Request("http://localhost/api/rooms/c-510"), params("c-510"))).json()) as RoomDetail;
    expect(detail.room.recentReports).toEqual([{ kind: "projector", count: 1 }]);
  });
});

describe("reports in the room data", () => {
  it("every room has recentReports, empty by default", async () => {
    expect((await getRoomDetail("c-510", NOW))!.room.recentReports).toEqual([]);
    expect((await listRooms({}, NOW)).every((room) => Array.isArray(room.recentReports))).toBe(true);
  });

  it("do not change the status of the room", async () => {
    const before = (await getRoomDetail("c-510", NOW))!.room;
    addReport("c-510", { kind: "occupied", note: null }, NOW);
    addReport("c-510", { kind: "wrong_schedule", note: null }, NOW);
    const after = (await getRoomDetail("c-510", NOW))!.room;
    expect(after.recentReports).toHaveLength(2);
    expect({ status: after.status, until: after.until }).toEqual({ status: before.status, until: before.until });
  });

  it("show up in the list of rooms too", async () => {
    addReport("c-510", { kind: "outlets", note: null }, NOW);
    const room = (await listRooms({}, NOW)).find((r) => r.id === "c-510")!;
    expect(room.recentReports).toEqual([{ kind: "outlets", count: 1 }]);
  });
});
