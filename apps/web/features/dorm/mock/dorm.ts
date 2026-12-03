// Mock of features/dorm/queries/dorm.ts (TODO-42) and leave_dorm_room() (TODO-43).

import {
  DEMO_DORM,
  DEMO_ROOMS,
  isDemoDormAdmin,
  latency,
  readSession,
  readState,
  writeState,
  type DemoRoom,
  type DemoState,
} from "./store";
import type { MyDorm, QueryResult } from "./types";

export function roomOf(state: DemoState, email: string): DemoRoom | null {
  const roomId = state.members[email];
  return DEMO_ROOMS.find((room) => room.id === roomId) ?? null;
}

/** Residents of a room: the demo names plus demo accounts that joined it. */
export function residentsOf(state: DemoState, room: DemoRoom): string[] {
  const accounts = Object.entries(state.members)
    .filter(([, roomId]) => roomId === room.id)
    .map(([email]) => email.split("@")[0]);
  return [...room.others, ...accounts];
}

export function myDormFor(state: DemoState, email: string): MyDorm | null {
  const room = roomOf(state, email);
  if (!room) return null;
  const me = email.split("@")[0];
  return {
    dorm: { ...DEMO_DORM },
    room: { id: room.id, number: room.number, floor: room.floor, capacity: room.capacity },
    roommates: residentsOf(state, room)
      .filter((name) => name !== me)
      .map((displayName) => ({ displayName })),
    isDormAdmin: isDemoDormAdmin(email),
  };
}

/** The signed-in user's dorm, room and roommates, or null when they are not a member. */
export async function getMyDorm(): Promise<MyDorm | null> {
  await latency();
  const session = readSession();
  if (!session) return null;
  return myDormFor(readState(), session.email);
}

/** Leaves the room; future laundry bookings are cancelled, as leave_dorm_room() will. */
export async function leaveDormRoom(now = new Date()): Promise<QueryResult<null, "not_member">> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session || !state.members[session.email]) return { ok: false, error: "not_member" };
  const members = { ...state.members };
  delete members[session.email];
  writeState({
    ...state,
    members,
    bookings: state.bookings.map((booking) =>
      booking.email === session.email &&
      booking.status === "active" &&
      new Date(booking.startsAt) > now
        ? { ...booking, status: "cancelled" }
        : booking,
    ),
  });
  return { ok: true, data: null };
}
