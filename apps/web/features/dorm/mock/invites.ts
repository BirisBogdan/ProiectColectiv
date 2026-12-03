// Mock of features/dorm/queries/invites.ts (TODO-43).

import { DEMO_ROOMS, latency, readSession, readState, writeState } from "./store";
import { residentsOf } from "./dorm";
import type { CreateInviteError, DormInvite, QueryResult, RedeemError } from "./types";

// Same alphabet as create_dorm_invite: no 0/O/1/I/L, which are easy to misread.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const WEEK = 7 * 24 * 60 * 60 * 1000;

function randomCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/** Creates a code for the user's own room: max uses = the free places in the room. */
export async function createInvite(
  now = new Date(),
): Promise<QueryResult<DormInvite, CreateInviteError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const roomId = session ? state.members[session.email] : undefined;
  const room = DEMO_ROOMS.find((candidate) => candidate.id === roomId);
  if (!session || !room) return { ok: false, error: "not_member" };
  const free = room.capacity - residentsOf(state, room).length;
  if (free <= 0) return { ok: false, error: "room_full" };
  const invite = {
    code: randomCode(),
    roomId: room.id,
    createdBy: session.email,
    expiresAt: new Date(now.getTime() + WEEK).toISOString(),
    maxUses: free,
    uses: 0,
    revoked: false,
  };
  writeState({ ...state, invites: [...state.invites, invite] });
  return {
    ok: true,
    data: { code: invite.code, expiresAt: invite.expiresAt, maxUses: free, uses: 0 },
  };
}

/** Joins the room of a code. The checks run in the same order as redeem_dorm_invite. */
export async function redeemInvite(
  code: string,
  now = new Date(),
): Promise<QueryResult<{ roomId: string }, RedeemError>> {
  await latency();
  const session = readSession();
  if (!session) return { ok: false, error: "failed" };
  const state = readState();
  if (state.members[session.email]) return { ok: false, error: "already_member" };
  const invite = state.invites.find((candidate) => candidate.code === code);
  if (!invite) return { ok: false, error: "invalid_code" };
  if (invite.revoked) return { ok: false, error: "revoked" };
  if (new Date(invite.expiresAt) <= now) return { ok: false, error: "expired" };
  if (invite.uses >= invite.maxUses) return { ok: false, error: "used_up" };
  const room = DEMO_ROOMS.find((candidate) => candidate.id === invite.roomId)!;
  if (residentsOf(state, room).length >= room.capacity) return { ok: false, error: "room_full" };
  writeState({
    ...state,
    members: { ...state.members, [session.email]: room.id },
    invites: state.invites.map((candidate) =>
      candidate === invite ? { ...candidate, uses: candidate.uses + 1 } : candidate,
    ),
  });
  return { ok: true, data: { roomId: room.id } };
}
