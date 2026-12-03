import { getBrowserSupabase, type BrowserSupabase } from "@/lib/supabase/browser";

// Live check-in counts (TODO-35). The database sends, after every check-in and check-out, the
// room's new count on the public Realtime topic 'room-checkins', event 'count' (migration
// checkin_counts_broadcast): { room_id, active_count }, never user_id.
//
// One channel for the whole page, shared by every listener: on a wide screen the list and the
// open room are both on screen, and they must not open two subscriptions. The channel opens with
// the first listener and closes with the last.
//
// Expiry is not an event, so the pages keep their 60-second refresh as the fallback.

export const LIVE_CHECKINS_TOPIC = "room-checkins";
export const LIVE_CHECKINS_EVENT = "count";

export type LiveCount = { roomId: string; count: number };
export type LiveCountListener = (update: LiveCount) => void;

/** A source of live counts. Returns the function that closes it. */
export interface LiveCheckinsChannel {
  open(onCount: LiveCountListener): () => void;
}

/** The broadcast payload, or null when it is not one (never trust what comes over the wire). */
export function parseLiveCount(payload: unknown): LiveCount | null {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("room_id" in payload) ||
    typeof payload.room_id !== "string" ||
    !("active_count" in payload) ||
    typeof payload.active_count !== "number" ||
    !Number.isInteger(payload.active_count) ||
    payload.active_count < 0
  ) {
    return null;
  }
  return { roomId: payload.room_id, count: payload.active_count };
}

export function supabaseCheckinsChannel(client: BrowserSupabase): LiveCheckinsChannel {
  return {
    open(onCount) {
      const channel = client
        .channel(LIVE_CHECKINS_TOPIC)
        .on("broadcast", { event: LIVE_CHECKINS_EVENT }, (message) => {
          const update = parseLiveCount(message.payload);
          if (update) onCount(update);
        })
        .subscribe();
      return () => {
        void client.removeChannel(channel);
      };
    },
  };
}

// --- the shared channel ------------------------------------------------------------------------

let override: LiveCheckinsChannel | null | undefined;

/** Tests only: use this channel (or none, with null). `undefined` goes back to Supabase. */
export function setLiveCheckinsChannel(next: LiveCheckinsChannel | null | undefined): void {
  override = next;
}

function currentChannel(): LiveCheckinsChannel | null {
  if (override !== undefined) return override;
  const client = getBrowserSupabase();
  return client ? supabaseCheckinsChannel(client) : null;
}

const listeners = new Set<LiveCountListener>();
let close: (() => void) | null = null;

function broadcast(update: LiveCount) {
  listeners.forEach((listener) => listener(update));
}

/**
 * Listens to the live counts. Returns the function that stops listening; the last one to stop
 * closes the channel. Without Supabase configured it does nothing.
 */
export function subscribeLiveCheckins(listener: LiveCountListener): () => void {
  listeners.add(listener);
  if (!close) {
    const channel = currentChannel();
    if (channel) close = channel.open(broadcast);
  }
  return () => {
    if (!listeners.delete(listener)) return; // already stopped
    if (listeners.size === 0 && close) {
      close();
      close = null;
    }
  };
}

/** The list with the new count on the matching room only; the same array when nothing changes. */
export function applyLiveCount<T extends { id: string; activeCheckins: number }>(
  rooms: T[],
  { roomId, count }: LiveCount,
): T[] {
  const index = rooms.findIndex((room) => room.id === roomId);
  if (index === -1 || rooms[index].activeCheckins === count) return rooms;
  const next = [...rooms];
  next[index] = { ...rooms[index], activeCheckins: count };
  return next;
}
