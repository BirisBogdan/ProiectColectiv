import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LIVE_CHECKINS_EVENT,
  LIVE_CHECKINS_TOPIC,
  applyLiveCount,
  parseLiveCount,
  setLiveCheckinsChannel,
  subscribeLiveCheckins,
  supabaseCheckinsChannel,
  type LiveCheckinsChannel,
  type LiveCountListener,
} from "@/features/rooms/live-checkins";
import type { BrowserSupabase } from "@/lib/supabase/browser";

/** A channel we drive by hand: `send` plays the database's broadcast. */
function fakeChannel() {
  let onCount: LiveCountListener | null = null;
  const channel = {
    opened: 0,
    closed: 0,
    open: vi.fn<LiveCheckinsChannel["open"]>((listener) => {
      channel.opened++;
      onCount = listener;
      return () => {
        channel.closed++;
        onCount = null;
      };
    }),
    send(roomId: string, count: number) {
      onCount?.({ roomId, count });
    },
  };
  return channel;
}

const rooms = [
  { id: "c-510", code: "C510", activeCheckins: 0 },
  { id: "c-512", code: "C512", activeCheckins: 2 },
  { id: "l-001", code: "L001", activeCheckins: 1 },
];

const stops: (() => void)[] = [];
function listen(listener: LiveCountListener) {
  const stop = subscribeLiveCheckins(listener);
  stops.push(stop);
  return stop;
}

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  setLiveCheckinsChannel(undefined);
});

describe("applyLiveCount", () => {
  it("changes the count of the matching room and of no other", () => {
    const next = applyLiveCount(rooms, { roomId: "c-512", count: 3 });
    expect(next.map((room) => room.activeCheckins)).toEqual([0, 3, 1]);
    expect(next[0]).toBe(rooms[0]);
    expect(next[2]).toBe(rooms[2]);
    expect(rooms[1].activeCheckins).toBe(2); // the old list is not changed
  });

  it("returns the same list for an unknown room or an unchanged count", () => {
    expect(applyLiveCount(rooms, { roomId: "nu-exista", count: 5 })).toBe(rooms);
    expect(applyLiveCount(rooms, { roomId: "c-512", count: 2 })).toBe(rooms);
  });

  it("can bring a count down to zero", () => {
    expect(applyLiveCount(rooms, { roomId: "l-001", count: 0 })[2].activeCheckins).toBe(0);
  });
});

describe("parseLiveCount", () => {
  it("reads the broadcast payload", () => {
    expect(parseLiveCount({ room_id: "c-510", active_count: 4 })).toEqual({
      roomId: "c-510",
      count: 4,
    });
  });

  it.each([
    null,
    "c-510",
    {},
    { room_id: "c-510" },
    { active_count: 1 },
    { room_id: 7, active_count: 1 },
    { room_id: "c-510", active_count: "1" },
    { room_id: "c-510", active_count: -1 },
    { room_id: "c-510", active_count: 1.5 },
  ])("ignores a malformed payload: %j", (payload) => {
    expect(parseLiveCount(payload)).toBeNull();
  });
});

describe("subscribeLiveCheckins", () => {
  it("passes every event to the listener, which updates the matching card only", () => {
    const channel = fakeChannel();
    setLiveCheckinsChannel(channel);
    let list = rooms;
    listen((update) => {
      list = applyLiveCount(list, update);
    });

    channel.send("c-510", 1);
    expect(list.map((room) => room.activeCheckins)).toEqual([1, 2, 1]);
    channel.send("c-510", 2);
    expect(list.map((room) => room.activeCheckins)).toEqual([2, 2, 1]);
  });

  it("opens one channel for many listeners and closes it with the last one", () => {
    const channel = fakeChannel();
    setLiveCheckinsChannel(channel);
    const list = vi.fn();
    const header = vi.fn();

    const stopList = listen(list);
    const stopHeader = listen(header);
    expect(channel.opened).toBe(1);

    channel.send("c-512", 3);
    expect(list).toHaveBeenCalledWith({ roomId: "c-512", count: 3 });
    expect(header).toHaveBeenCalledWith({ roomId: "c-512", count: 3 });

    stopList();
    expect(channel.closed).toBe(0);
    stopHeader();
    expect(channel.closed).toBe(1);
  });

  it("delivers nothing after unsubscribing (unmount), and stopping twice is harmless", () => {
    const channel = fakeChannel();
    setLiveCheckinsChannel(channel);
    const listener = vi.fn();

    const stop = listen(listener);
    stop();
    stop();
    channel.send("c-510", 1);

    expect(listener).not.toHaveBeenCalled();
    expect(channel.closed).toBe(1);
  });

  it("opens a new channel when someone listens again after it was closed", () => {
    const channel = fakeChannel();
    setLiveCheckinsChannel(channel);
    listen(vi.fn())();
    const listener = vi.fn();
    listen(listener);
    channel.send("c-510", 1);

    expect(channel.opened).toBe(2);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("does nothing without Supabase configured (demo data, end-to-end tests)", () => {
    setLiveCheckinsChannel(null);
    const listener = vi.fn();
    const stop = listen(listener);
    expect(() => stop()).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("supabaseCheckinsChannel", () => {
  it("listens to the count broadcast on room-checkins and removes the channel on close", () => {
    let handler: ((message: { payload: unknown }) => void) | null = null;
    const realtime = {
      on: vi.fn((_type: string, _filter: { event: string }, callback: typeof handler) => {
        handler = callback;
        return realtime;
      }),
      subscribe: vi.fn(() => realtime),
    };
    const client = {
      channel: vi.fn(() => realtime),
      removeChannel: vi.fn(async () => "ok"),
    };
    const onCount = vi.fn();

    const close = supabaseCheckinsChannel(client as unknown as BrowserSupabase).open(onCount);
    expect(client.channel).toHaveBeenCalledWith(LIVE_CHECKINS_TOPIC);
    expect(realtime.on).toHaveBeenCalledWith(
      "broadcast",
      { event: LIVE_CHECKINS_EVENT },
      expect.any(Function),
    );
    expect(realtime.subscribe).toHaveBeenCalledOnce();

    handler!({ payload: { room_id: "c-512", active_count: 2 } });
    handler!({ payload: { room_id: "c-512", user_id: "x" } }); // malformed: ignored
    expect(onCount).toHaveBeenCalledTimes(1);
    expect(onCount).toHaveBeenCalledWith({ roomId: "c-512", count: 2 });

    close();
    expect(client.removeChannel).toHaveBeenCalledWith(realtime);
  });
});
