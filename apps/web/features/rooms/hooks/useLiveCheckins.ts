"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { subscribeLiveCheckins, type LiveCount } from "@/features/rooms/live-checkins";

/**
 * Calls `onCount` with every live check-in count (TODO-35). Subscribes after the first render
 * (never on the server, so no hydration mismatch) and unsubscribes on unmount.
 */
export function useLiveCheckins(onCount: (update: LiveCount) => void): void {
  // The latest callback, without resubscribing every time the caller re-renders.
  const handle = useEffectEvent(onCount);
  useEffect(() => subscribeLiveCheckins((update) => handle(update)), []);
}

/**
 * The live number of people in one room. `initial` is what the server sent; a new value from
 * the server (the 60-second refresh) wins over an older live update.
 */
export function useLiveCheckinCount(roomId: string, initial: number): number {
  // The live count, remembered with the server value it replaced.
  const [live, setLive] = useState<{ roomId: string; base: number; count: number } | null>(null);
  useLiveCheckins((update) => {
    if (update.roomId === roomId) setLive({ roomId, base: initial, count: update.count });
  });
  return live && live.roomId === roomId && live.base === initial ? live.count : initial;
}
