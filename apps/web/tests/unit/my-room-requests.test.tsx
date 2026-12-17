import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { resetDemo } from "@/features/dorm/mock/store";
import {
  canCancel,
  MyRoomRequests,
  myNextRequestFor,
  requestWhen,
  splitRequests,
  unseenCount,
} from "@/features/rooms/components/MyRoomRequests";
import {
  RoomRequestStatusBadge,
  roomRequestStatusLabel,
} from "@/features/rooms/components/RoomRequestStatusBadge";
import {
  cancelMyRoomRequest,
  createRoomRequest,
  getMyRoomRequests,
  markMyRoomRequestsSeen,
  rejectRoomRequest,
  resetRoomRequestsDemo,
  type RoomRequest,
  type RoomRequestStatus,
} from "@/features/rooms/mock/requests";
import {
  CANCEL_ROOM_REQUEST_ERRORS,
  ROOM_REQUESTS_DEMO,
} from "@/features/rooms/request-source";
import { selectedRoomId } from "@/features/rooms/room-route";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

// Monday 7 December 2026, 10:00 in Bucharest, inside the demo teaching period.
const NOW = new Date("2026-12-07T08:00:00Z");

function request(id: string, overrides: Partial<RoomRequest> = {}): RoomRequest {
  return {
    id,
    roomId: "c-510",
    roomCode: "C510",
    buildingName: "Clădirea Centrală",
    facultyId: "FMI",
    startsAt: "2026-12-14T16:00:00Z",
    endsAt: "2026-12-14T18:00:00Z",
    attendees: 10,
    reason: "Pregătim prezentarea de grup pentru proiectul colectiv.",
    status: "pending",
    decisionNote: null,
    decidedAt: null,
    studentSeenAt: null,
    createdAt: "2026-12-07T07:00:00Z",
    ...overrides,
  };
}

describe("the status badge", () => {
  it.each([
    ["pending", "În așteptare", "Pending"],
    ["approved", "Aprobată", "Approved"],
    ["rejected", "Respinsă", "Rejected"],
    ["cancelled", "Anulată", "Cancelled"],
    ["expired", "Expirată", "Expired"],
  ] as const)("%s is written out: „%s” / „%s”", (status, ro, en) => {
    expect(roomRequestStatusLabel(status, messages.ro)).toBe(ro);
    expect(roomRequestStatusLabel(status, messages.en)).toBe(en);
    expect(
      renderToStaticMarkup(<RoomRequestStatusBadge status={status} t={messages.ro} />),
    ).toContain(`>${ro}</span>`);
  });
});

describe("the order", () => {
  it("puts upcoming requests first, soonest first, then the history, most recent first", () => {
    const requests = [
      request("later", { startsAt: "2026-12-20T10:00:00Z", endsAt: "2026-12-20T12:00:00Z" }),
      request("old-rejected", {
        status: "rejected",
        startsAt: "2026-12-01T10:00:00Z",
        endsAt: "2026-12-01T12:00:00Z",
      }),
      request("soon", { status: "approved" }),
      request("future-rejected", {
        status: "rejected",
        startsAt: "2026-12-22T10:00:00Z",
        endsAt: "2026-12-22T12:00:00Z",
      }),
      request("expired", {
        status: "expired",
        startsAt: "2026-12-05T10:00:00Z",
        endsAt: "2026-12-05T12:00:00Z",
      }),
    ];
    const { upcoming, history } = splitRequests(requests, NOW);
    expect(upcoming.map((r) => r.id)).toEqual(["soon", "later"]);
    expect(history.map((r) => r.id)).toEqual(["future-rejected", "expired", "old-rejected"]);
  });
});

describe("the cancel button", () => {
  it.each([
    ["pending", true],
    ["approved", true],
    ["rejected", false],
    ["cancelled", false],
    ["expired", false],
  ] as const)("on a future %s request: %s", (status, allowed) => {
    expect(canCancel(request("r", { status: status as RoomRequestStatus }), NOW)).toBe(allowed);
  });

  it("is gone once the request has started", () => {
    const started = new Date("2026-12-14T16:30:00Z");
    expect(canCancel(request("r", { status: "approved" }), started)).toBe(false);
  });

  it("is shown only where it is allowed, with the note of a rejection", () => {
    const html = renderToStaticMarkup(
      <MyRoomRequests
        requests={[
          request("a"),
          request("b", {
            status: "rejected",
            decisionNote: "Sala e folosită pentru examen.",
            decidedAt: "2026-12-07T09:00:00Z",
          }),
        ]}
        now={NOW}
        newIds={new Set(["b"])}
        onCancel={async () => null}
      />,
    );
    expect(html.match(/Anulează cererea/g)).toHaveLength(1);
    expect(html).toContain("Nota decanatului: </span>Sala e folosită pentru examen.");
    expect(html).toContain(">Nou</span>");
    expect(html).toContain('href="/rooms/c-510"');
  });

  it("invites to find a room when there are no requests", () => {
    const html = renderToStaticMarkup(
      <MyRoomRequests requests={[]} now={NOW} newIds={new Set()} onCancel={async () => null} />,
    );
    expect(html).toContain("Nu ai trimis nicio cerere.");
  });
});

describe("dates and the line on the room page", () => {
  it("shows the day and the interval in Bucharest time", () => {
    expect(requestWhen(request("r"), "ro", messages.ro)).toMatch(
      /^lun\.?, 14 dec\.?, 18:00–20:00$/,
    );
  });

  it("finds my next live request for the room", () => {
    const requests = [
      request("other-room", { roomId: "l-001" }),
      request("rejected", { status: "rejected" }),
      request("next", { startsAt: "2026-12-10T10:00:00Z", endsAt: "2026-12-10T11:00:00Z" }),
    ];
    expect(myNextRequestFor(requests, "c-510", NOW)?.id).toBe("next");
    expect(myNextRequestFor(requests, "s-10", NOW)).toBeNull();
    expect(messages.ro.rooms.myRequests.onRoom.pending("joi, 16:00–18:00")).toBe(
      "Ai o cerere în așteptare pentru joi, 16:00–18:00.",
    );
  });

  it("never reads /rooms/requests as a room", () => {
    expect(selectedRoomId("/rooms/requests")).toBeNull();
    expect(selectedRoomId("/rooms/c-510")).toBe("c-510");
  });
});

describe("the header badge, on the mock", () => {
  const STUDENT = "badge.test@stud.ubbcluj.ro";

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    stubBrowserStorage();
    resetDemo();
    resetRoomRequestsDemo();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function submit(): Promise<string> {
    await verifyCode(STUDENT, DEMO_OTP);
    const sent = await createRoomRequest(
      {
        roomId: "c-510",
        startsAt: "2026-12-14T18:00:00+02:00",
        endsAt: "2026-12-14T20:00:00+02:00",
        attendees: 10,
        reason: "Pregătim prezentarea de grup pentru proiectul colectiv.",
      },
      NOW,
    );
    if (!sent.ok) throw new Error(sent.error);
    return sent.data.id;
  }

  it("counts a rejection until the student opens the page, then clears", async () => {
    const id = await submit();
    expect(unseenCount(await getMyRoomRequests(NOW))).toBe(0);

    await verifyCode("secretariat.demo@ubbcluj.ro", DEMO_OTP);
    expect((await rejectRoomRequest(id, "Sala e folosită pentru examen.", NOW)).ok).toBe(true);

    await verifyCode(STUDENT, DEMO_OTP);
    const decided = await getMyRoomRequests(NOW);
    expect(unseenCount(decided)).toBe(1);
    expect(decided[0]).toMatchObject({
      status: "rejected",
      decisionNote: "Sala e folosită pentru examen.",
      buildingName: "Clădirea Centrală",
    });

    await markMyRoomRequestsSeen(NOW);
    expect(unseenCount(await getMyRoomRequests(NOW))).toBe(0);
  });

  it("does not count the student's own cancellation", async () => {
    const id = await submit();
    expect((await cancelMyRoomRequest(id, NOW)).ok).toBe(true);
    const [cancelled] = await getMyRoomRequests(NOW);
    expect(cancelled.status).toBe("cancelled");
    expect(unseenCount([cancelled])).toBe(0);
  });
});

describe("the cancel errors of cancel_my_room_request", () => {
  it.each([...CANCEL_ROOM_REQUEST_ERRORS, "failed" as const])(
    "%s has its own message in both languages",
    (error) => {
      const ro = messages.ro.rooms.myRequests.cancelErrors[error];
      const en = messages.en.rooms.myRequests.cancelErrors[error];
      expect(ro).toBeTruthy();
      expect(en).toBeTruthy();
      expect(ro).not.toBe(en);
    },
  );
});

describe("request-source", () => {
  it("uses the mock only when NEXT_PUBLIC_DORM_DATA_SOURCE=mock (the tests)", () => {
    expect(ROOM_REQUESTS_DEMO).toBe(true);
  });

  it("uses Supabase when the variable is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", "");
    vi.resetModules();
    try {
      const source = await import("@/features/rooms/request-source");
      expect(source.ROOM_REQUESTS_DEMO).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
