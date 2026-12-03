import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoomCard } from "@/features/rooms/components/RoomCard";
import { RoomHeader } from "@/features/rooms/components/RoomHeader";
import { isRoomList } from "@/features/rooms/components/RoomList";
import type { RoomWithStatus } from "@/features/rooms/types";

// TODO-31: rooms of the real catalog may have floor and capacity null = not checked yet
// (TODO-28). The UI says so instead of showing a made-up number, and the list accepts them.

const room: RoomWithStatus = {
  id: "c-036",
  buildingId: "fsega",
  code: "C036",
  buildingName: "FSEGA",
  floor: null,
  capacity: null,
  hasOutlets: false,
  hasProjector: false,
  status: "free",
  until: null,
  activeCheckins: 0,
  recentReports: [],
};

describe("a room whose floor and capacity are not checked yet", () => {
  it("is a valid row of GET /api/rooms", () => {
    expect(isRoomList([room])).toBe(true);
    expect(isRoomList([{ ...room, capacity: "40" }])).toBe(false);
    expect(isRoomList([{ ...room, floor: 1.5 }])).toBe(false);
  });

  it("RoomCard says the seats are not checked and shows no floor", () => {
    const html = renderToStaticMarkup(<RoomCard room={room} />);
    expect(html).toContain("Locuri neverificate");
    expect(html).not.toContain("null");
    expect(html).not.toContain("Etaj");
  });

  it("RoomHeader says not checked for both", () => {
    const html = renderToStaticMarkup(<RoomHeader room={room} />);
    expect(html).toMatch(/Etaj<\/dt><dd[^>]*>\s*Neverificat\s*<\/dd>/);
    expect(html).toMatch(/Capacitate<\/dt><dd[^>]*>\s*Neverificat\s*<\/dd>/);
    expect(html).not.toContain("null");
  });

  it("a checked room still shows its numbers", () => {
    const html = renderToStaticMarkup(<RoomCard room={{ ...room, floor: 3, capacity: 40 }} />);
    expect(html).toContain("40 locuri");
    expect(html).toContain("Etaj 3");
  });
});
