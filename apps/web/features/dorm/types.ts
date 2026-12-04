// The Module C contract for the dorm core (TODO-42). The shapes are the same as the frontend
// draft in ./mock/types.ts (TODO-51), so the pages switch from the mock to ./queries without
// changes. The types of later items (invites, laundry bookings, reports, announcements) stay
// in ./mock/types.ts until their backend items add them here.

export const DORM_CAMPUSES = ["hasdeu", "economica"] as const;
export type DormCampus = (typeof DORM_CAMPUSES)[number];

export interface Dorm {
  id: string;
  slug: string;
  name: string;
  campus: DormCampus;
}

export interface DormRoom {
  id: string;
  number: string;
  floor: number;
  capacity: number;
}

/** The signed-in user's dorm, room and roommates (getMyDorm). */
export interface MyDorm {
  dorm: Dorm;
  room: DormRoom;
  /** Active roommates, display names only: my_roommates() never returns emails. */
  roommates: { displayName: string }[];
  isDormAdmin: boolean;
}

export type MachineKind = "washer" | "dryer";
export type MachineStatusValue = "working" | "out_of_order" | "retired";

export interface LaundryMachine {
  id: string;
  label: string;
  kind: MachineKind;
  status: MachineStatusValue;
}

/** A typed result instead of a thrown error, so each page can show the right message. */
export type QueryResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

// ---- Invites (TODO-43) ----

export const REDEEM_ERRORS = [
  "invalid_code",
  "expired",
  "revoked",
  "used_up",
  "room_full",
  "already_member",
] as const;
export type RedeemError = (typeof REDEEM_ERRORS)[number] | "failed";

export interface DormInvite {
  code: string;
  expiresAt: string; // ISO timestamptz
  maxUses: number;
  uses: number;
}

export type CreateInviteError = "not_member" | "room_full" | "failed";
export type RevokeInviteError = "invalid_code" | "not_allowed" | "failed";
export type LeaveDormError = "not_member" | "failed";

// ---- Laundry bookings (TODO-44) ----

export type SlotState = "free" | "booked" | "mine" | "past";

export interface LaundrySlot {
  startsAt: string; // ISO
  endsAt: string; // ISO
  state: SlotState;
  /** Only on "mine": the booking to cancel. Others' bookings never carry an id or a user. */
  bookingId?: string;
}

export interface LaundryMachineDay {
  machine: LaundryMachine;
  /** The "Posibil defectă" warning of TODO-45: 3+ not_working reports in 24 h. */
  possiblyBroken: boolean;
  slots: LaundrySlot[];
}

export type CancelReason = "machine_out_of_order" | null;

export interface LaundryBooking {
  id: string;
  machineId: string;
  machineLabel: string;
  startsAt: string;
  endsAt: string;
  status: "active" | "cancelled";
  cancelReason: CancelReason;
}

export const BOOK_ERRORS = [
  "not_member",
  "machine_unavailable",
  "invalid_slot",
  "slot_taken",
  "too_many_bookings",
] as const;
export type BookError = (typeof BOOK_ERRORS)[number] | "failed";

export type CancelBookingError = "not_found" | "already_started" | "failed";
