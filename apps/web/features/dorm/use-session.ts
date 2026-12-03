"use client";

import { useSyncExternalStore } from "react";
import { readSession, subscribeSession } from "./backend";
import type { Session } from "./mock/types";

// The server cannot see the session, so it renders "not known yet"; React also uses this
// during hydration. Pages redirect to /login only on null, never on undefined, so a signed-in
// user is not sent to /login for one frame after a refresh.
const getServerSnapshot = (): Session | null | undefined => undefined;

/** The signed-in user; null when signed out; undefined while it is not known yet. */
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(subscribeSession, readSession, getServerSnapshot);
}
