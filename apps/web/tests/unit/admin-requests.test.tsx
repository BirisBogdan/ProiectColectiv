import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestDecision } from "@/features/admin/components/RequestDecision";
import {
  decisionNoteMissing,
  filterQueue,
  queueBuildings,
  requestWarnings,
  tabStatus,
} from "@/features/admin/lib/queue";
import { isSignInEmail, isStaffEmail } from "@/features/dorm/lib/auth";
import { DEMO_OTP, sendCode, verifyCode } from "@/features/dorm/mock/auth";
import { resetDemo } from "@/features/dorm/mock/store";
import {
  addDemoRoomRequests,
  approveRoomRequest,
  AUTO_REJECT_NOTE,
  cancelApprovedRoomRequest,
  createRoomRequest,
  demoAdminFacultiesOf,
  getAdminRoomRequests,
  getMyAdminFaculties,
  getMyRoomRequests,
  rejectRoomRequest,
  resetRoomRequestsDemo,
  type AdminRoomRequest,
  type NewRoomRequest,
} from "@/features/rooms/mock/requests";
import { stubBrowserStorage } from "./dorm-test-storage";

// Monday 7 December 2026, 10:00 in Bucharest, inside the demo teaching period.
const NOW = new Date("2026-12-07T08:00:00Z");
const ADMIN = "secretariat.demo@ubbcluj.ro";
const REASON = "Pregătim prezentarea de grup pentru proiectul colectiv.";

/** c-510 on Monday 14 December 2026 (classes until 16:00), `from`–`to` in Bucharest. */
function request(from: string, to: string, extra: Partial<NewRoomRequest> = {}): NewRoomRequest {
  return {
    roomId: "c-510",
    startsAt: `2026-12-14T${from}:00+02:00`,
    endsAt: `2026-12-14T${to}:00+02:00`,
    attendees: 10,
    reason: REASON,
    ...extra,
  };
}

async function sendAs(email: string, input: NewRoomRequest): Promise<string> {
  await verifyCode(email, DEMO_OTP);
  const sent = await createRoomRequest(input, NOW);
  if (!sent.ok) throw new Error(`the request should pass, not ${sent.error}`);
  return sent.data.id;
}

function row(extra: Partial<AdminRoomRequest> = {}): AdminRoomRequest {
  return {
    id: "r1",
    roomId: "c-510",
    roomCode: "C510",
    startsAt: "2026-12-14T16:00:00Z",
    endsAt: "2026-12-14T18:00:00Z",
    attendees: 10,
    reason: REASON,
    status: "pending",
    decisionNote: null,
    decidedAt: null,
    createdAt: "2026-12-07T08:00:00Z",
    buildingId: "fmi-central",
    buildingName: "Clădirea Centrală",
    facultyId: "FMI",
    capacity: 40,
    studentName: "ana.pop",
    overlappingPending: 0,
    scheduleUnknown: false,
    ...extra,
  };
}

describe("the login form's addresses (TODO-75)", () => {
  it.each(["secretariat.demo@ubbcluj.ro", "  Decanat@UBBCLUJ.ro "])(
    "accepts the staff %j",
    (email) => {
      expect(isStaffEmail(email)).toBe(true);
      expect(isSignInEmail(email)).toBe(true);
    },
  );

  it("still accepts students", () => expect(isSignInEmail("ion@stud.ubbcluj.ro")).toBe(true));

  it.each([
    "x@gmail.com",
    "x@ubbcluj.ro.evil.com",
    "x@cs.ubbcluj.ro",
    "a@b@ubbcluj.ro",
    "@ubbcluj.ro",
  ])("refuses %j", (email) => expect(isSignInEmail(email)).toBe(false));
});

describe("the demo hook: only staff on the list (TODO-68)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    stubBrowserStorage();
    resetDemo();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends a code to the demo office and a student, not to others", async () => {
    expect((await sendCode(ADMIN)).ok).toBe(true);
    expect((await sendCode("ion@stud.ubbcluj.ro")).ok).toBe(true);
    expect(await sendCode("altcineva@ubbcluj.ro")).toEqual({
      ok: false,
      error: "not_student_email",
    });
    expect(await sendCode("x@gmail.com")).toEqual({ ok: false, error: "not_student_email" });
  });

  it("knows who is a faculty admin", () => {
    expect(demoAdminFacultiesOf(ADMIN)).toEqual(["FMI"]);
    expect(demoAdminFacultiesOf("secretariat@stud.ubbcluj.ro")).toEqual(["FMI"]);
    expect(demoAdminFacultiesOf("ion@stud.ubbcluj.ro")).toEqual([]);
    expect(demoAdminFacultiesOf(null)).toEqual([]);
  });
});

describe("the admin's functions on the mock (TODO-70)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    stubBrowserStorage();
    resetDemo();
    resetRoomRequestsDemo();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows nothing to a student: the page answers 404", async () => {
    await sendAs("ion@stud.ubbcluj.ro", request("18:00", "20:00"));
    expect(await getMyAdminFaculties()).toEqual([]);
    expect(await getAdminRoomRequests({}, NOW)).toBeNull();
  });

  it("refuses a decision from a student", async () => {
    const id = await sendAs("ion@stud.ubbcluj.ro", request("18:00", "20:00"));
    expect(await approveRoomRequest(id, null, NOW)).toEqual({
      ok: false,
      error: "not_faculty_admin",
    });
  });

  it("lists pending first, with the student's name and the overlap count", async () => {
    await sendAs("ana@stud.ubbcluj.ro", request("18:00", "20:00"));
    await sendAs("mihai@stud.ubbcluj.ro", request("19:00", "21:00"));
    await sendAs("ioana@stud.ubbcluj.ro", request("17:00", "18:00", { roomId: "c-512" }));

    await verifyCode(ADMIN, DEMO_OTP);
    const rows = (await getAdminRoomRequests({ status: "pending" }, NOW)) ?? [];
    expect(rows.map((r) => [r.roomCode, r.studentName, r.overlappingPending])).toEqual([
      ["C512", "ioana", 0],
      ["C510", "ana", 1],
      ["C510", "mihai", 1],
    ]);
    expect(JSON.stringify(rows)).not.toContain("@stud.ubbcluj.ro");
  });

  it("approves one and rejects the overlapping ones with the automatic note", async () => {
    const ana = await sendAs("ana@stud.ubbcluj.ro", request("18:00", "20:00"));
    const mihai = await sendAs("mihai@stud.ubbcluj.ro", request("19:00", "21:00"));
    const later = await sendAs("radu@stud.ubbcluj.ro", request("20:00", "21:00"));

    await verifyCode(ADMIN, DEMO_OTP);
    expect(await approveRoomRequest(ana, "Cheia e la portar.", NOW)).toEqual({
      ok: true,
      data: { autoRejected: 1 },
    });
    const all = (await getAdminRoomRequests({}, NOW)) ?? [];
    expect(all.find((r) => r.id === mihai)).toMatchObject({
      status: "rejected",
      decisionNote: AUTO_REJECT_NOTE,
    });
    expect(all.find((r) => r.id === later)?.status).toBe("pending");
    expect((await getAdminRoomRequests({ status: "pending" }, NOW))?.map((r) => r.id)).toEqual([
      later,
    ]);

    // The student sees it approved, with the note.
    await verifyCode("ana@stud.ubbcluj.ro", DEMO_OTP);
    expect((await getMyRoomRequests(NOW))[0]).toMatchObject({
      status: "approved",
      decisionNote: "Cheia e la portar.",
    });
  });

  it("needs a note to reject and to cancel an approval", async () => {
    const id = await sendAs("ana@stud.ubbcluj.ro", request("18:00", "20:00"));
    await verifyCode(ADMIN, DEMO_OTP);
    expect(await rejectRoomRequest(id, "  nu ", NOW)).toEqual({
      ok: false,
      error: "note_required",
    });
    expect((await approveRoomRequest(id, null, NOW)).ok).toBe(true);
    expect(await cancelApprovedRoomRequest(id, "", NOW)).toEqual({
      ok: false,
      error: "note_required",
    });
    expect((await cancelApprovedRoomRequest(id, "Sala e necesară pentru examen.", NOW)).ok).toBe(
      true,
    );
    expect((await getAdminRoomRequests({}, NOW))?.[0].status).toBe("cancelled");
  });

  it("allows only the transitions of TODO-70", async () => {
    const id = await sendAs("ana@stud.ubbcluj.ro", request("18:00", "20:00"));
    await verifyCode(ADMIN, DEMO_OTP);
    expect((await rejectRoomRequest(id, "Sala e în renovare.", NOW)).ok).toBe(true);
    expect(await approveRoomRequest(id, null, NOW)).toEqual({ ok: false, error: "not_pending" });
    expect(await cancelApprovedRoomRequest(id, "Motiv suficient.", NOW)).toEqual({
      ok: false,
      error: "not_approved",
    });
    // After the start, a pending request is expired and cannot be approved.
    const other = await sendAs(
      "mihai@stud.ubbcluj.ro",
      request("16:00", "18:00", { roomId: "c-512" }),
    );
    await verifyCode(ADMIN, DEMO_OTP);
    expect(await approveRoomRequest(other, null, new Date("2026-12-15T08:00:00Z"))).toEqual({
      ok: false,
      error: "started",
    });
  });

  it("does not show an FSEGA request to the FMI admin; the demo seed has one", async () => {
    addDemoRoomRequests(NOW);
    await verifyCode(ADMIN, DEMO_OTP);
    const rows = (await getAdminRoomRequests({}, NOW)) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.facultyId === "FMI")).toBe(true);
    // One of the seeded requests is in the holidays: the timetable is not known.
    expect(rows.some((r) => r.scheduleUnknown)).toBe(true);
  });
});

describe("the queue's filters and warnings", () => {
  const rows = [
    row({ id: "a" }),
    row({ id: "b", startsAt: "2026-12-15T16:00:00Z", buildingId: "fsega", buildingName: "FSEGA" }),
    // 23:30 UTC on the 14th is already the 15th in Bucharest.
    row({ id: "c", startsAt: "2026-12-14T23:30:00Z" }),
  ];

  it("asks the right status for each tab", () => {
    expect(tabStatus("pending")).toBe("pending");
    expect(tabStatus("approved")).toBe("approved");
    expect(tabStatus("all")).toBeNull();
  });

  it("filters by building and by the day in Bucharest", () => {
    expect(filterQueue(rows, { buildingId: "", day: "" }).map((r) => r.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(filterQueue(rows, { buildingId: "fsega", day: "" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterQueue(rows, { buildingId: "", day: "2026-12-15" }).map((r) => r.id)).toEqual([
      "b",
      "c",
    ]);
    expect(
      filterQueue(rows, { buildingId: "fmi-central", day: "2026-12-15" }).map((r) => r.id),
    ).toEqual(["c"]);
    expect(queueBuildings(rows)).toEqual([
      { id: "fmi-central", name: "Clădirea Centrală" },
      { id: "fsega", name: "FSEGA" },
    ]);
  });

  it("warns about overlaps, an unknown timetable and too many people", () => {
    expect(requestWarnings(row())).toEqual([]);
    expect(
      requestWarnings(row({ overlappingPending: 2, scheduleUnknown: true, attendees: 50 })),
    ).toEqual([
      { kind: "overlapping", count: 2 },
      { kind: "scheduleUnknown" },
      { kind: "overCapacity" },
    ]);
    // No capacity known: never guessed, so no warning.
    expect(requestWarnings(row({ capacity: null, attendees: 500 }))).toEqual([]);
    // Decided requests need no warning.
    expect(requestWarnings(row({ status: "approved", overlappingPending: 1 }))).toEqual([]);
  });

  it("requires the note only to reject or cancel", () => {
    expect(decisionNoteMissing("approve", "")).toBe(false);
    expect(decisionNoteMissing("reject", "  abc  ")).toBe(true);
    expect(decisionNoteMissing("reject", "Sala e în renovare.")).toBe(false);
    expect(decisionNoteMissing("cancel", "")).toBe(true);
  });
});

describe("RequestDecision", () => {
  const html = (extra: Partial<AdminRoomRequest>) =>
    renderToStaticMarkup(<RequestDecision request={row(extra)} onDecided={() => {}} />);

  it("offers approve and reject while pending, cancel once approved, nothing after", () => {
    expect(html({})).toContain("Aprobă");
    expect(html({})).toContain("Respinge");
    expect(html({ status: "approved" })).toContain("Anulează aprobarea");
    expect(html({ status: "rejected" })).toBe("");
    expect(html({ status: "expired" })).toBe("");
  });
});
