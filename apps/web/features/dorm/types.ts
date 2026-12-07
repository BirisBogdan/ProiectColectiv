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
  /** TODO-57: the student gets an email 30 minutes before the slot. */
  remind: boolean;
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
export type SetReminderError = "not_found" | "failed";

// ---- Machine status and reports (TODO-45): the same shapes as ./mock/types.ts ----

export const MACHINE_ISSUE_KINDS = ["not_working", "leaking", "door_stuck", "other"] as const;
export type MachineIssueKind = (typeof MACHINE_ISSUE_KINDS)[number];
export type MachineIssueError = "already_reported" | "not_member" | "failed";
export type SetMachineStatusError = "not_dorm_admin" | "failed";

export const MACHINE_LIST_ERRORS = [
  "not_dorm_admin",
  "invalid_label",
  "invalid_kind",
  "label_taken",
] as const;
export type MachineListError = (typeof MACHINE_LIST_ERRORS)[number] | "failed";

// ---- Maintenance reports (TODO-46): the same shapes as ./mock/types.ts ----

export const REPORT_CATEGORIES = [
  "plumbing",
  "electrical",
  "heating",
  "furniture",
  "internet",
  "laundry",
  "cleaning",
  "other",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_STATUSES = ["sent", "in_progress", "resolved"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export interface MaintenanceReport {
  id: string;
  category: ReportCategory;
  description: string;
  /** Free text for common spaces ("baia de la etajul 2"); null for "în camera mea". */
  location: string | null;
  /** Room number when the report is about the author's room, null for common spaces. */
  roomNumber: string | null;
  photoPath: string | null;
  status: ReportStatus;
  createdAt: string;
  statusChangedAt: string;
}

export interface NewReport {
  category: ReportCategory;
  description: string;
  inMyRoom: boolean;
  location: string | null;
}

export type CreateReportError = "not_member" | "invalid" | "too_many_reports" | "failed";
export type AttachPhotoError = "too_large" | "failed";
export type SetReportStatusError = "not_dorm_admin" | "invalid_transition" | "failed";

// ---- Announcements (TODO-48): the same shapes as ./mock/types.ts ----

export const ANNOUNCEMENT_CATEGORIES = [
  "noise",
  "water",
  "electricity",
  "heating",
  "event",
  "lost_found",
  "other",
] as const;
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];

/** How long an announcement stays visible, in days ("1, 3, 7 zile" in TODO-54). */
export const ANNOUNCEMENT_DURATIONS = [1, 3, 7] as const;
export type AnnouncementDuration = (typeof ANNOUNCEMENT_DURATIONS)[number];

/** A row of dorm_announcements(): the author only by display name, never by email or id. */
export interface Announcement {
  id: string;
  /** The floor it is for; null = the whole dorm. */
  floor: number | null;
  category: AnnouncementCategory;
  title: string;
  body: string;
  isOfficial: boolean;
  authorName: string;
  createdAt: string;
  expiresAt: string;
  /** The author and the dorm_admin may delete it (delete_announcement). */
  canDelete: boolean;
}

export interface NewAnnouncement {
  category: AnnouncementCategory;
  /** True: the whole dorm. False: the author's own floor (the only other choice). */
  wholeDorm: boolean;
  title: string;
  body: string;
  durationDays: AnnouncementDuration;
  isOfficial: boolean;
}

export type PostAnnouncementError =
  "not_member" | "invalid" | "not_dorm_admin" | "too_many_announcements" | "failed";
export type DeleteAnnouncementError = "not_found" | "not_allowed" | "failed";

// ---- Room expenses (TODO-49). No frontend mock yet (TODO-55 is the page). ----
// Amounts are in bani (1/100 leu), as integers. The app only keeps notes: no money moves.

/** A row of room_balances(): positive = has to receive, negative = has to give. */
export interface RoomBalance {
  userId: string;
  displayName: string;
  balanceCents: number;
  isMe: boolean;
  /** False for someone who has left the room but still has expenses in it. */
  isActive: boolean;
}

export interface RoomExpense {
  id: string;
  description: string;
  amountCents: number;
  spentOn: string; // YYYY-MM-DD
  paidBy: string; // user id, as in RoomBalance.userId
  createdAt: string;
  shares: { userId: string; shareCents: number }[];
  /** Only who recorded it, within 48 hours (delete_expense). */
  canDelete: boolean;
}

export interface NewExpense {
  amountCents: number;
  description: string;
  spentOn: string; // YYYY-MM-DD, not in the future
  paidBy: string; // user id of a current roommate (or the caller)
  splitBetween: string[]; // user ids of current roommates
}

export type AddExpenseError = "not_member" | "invalid" | "failed";
export type DeleteExpenseError = "not_found" | "not_allowed" | "too_late" | "failed";
export type RecordSettlementError = "not_member" | "invalid" | "failed";

// ---- Lending between neighbours (TODO-50). No frontend mock yet (TODO-56 is the page). ----

/** A row of dorm_loan_board(): an open request, the requester only by display name. */
export interface LoanBoardEntry {
  id: string;
  item: string;
  note: string | null;
  neededUntil: string | null;
  floor: number | null;
  requesterName: string;
  createdAt: string;
  expiresAt: string;
  isMine: boolean;
}

export type LoanStatus = "open" | "accepted" | "returned";

/** A row of my_loans(): my requests and the loans I gave. */
export interface MyLoan {
  id: string;
  item: string;
  note: string | null;
  status: LoanStatus;
  role: "borrower" | "lender";
  /** The other person, once accepted: display name and current room number, nothing else. */
  otherName: string | null;
  otherRoomNumber: string | null;
  neededUntil: string | null;
  createdAt: string;
  acceptedAt: string | null;
  returnedAt: string | null;
}

export interface NewLoanRequest {
  item: string;
  note: string | null;
  neededUntil: string | null; // ISO
}

export type AskToBorrowError = "not_member" | "invalid" | "too_many_requests" | "failed";
export type OfferToLendError = "not_found" | "own_request" | "already_taken" | "expired" | "failed";
export type MarkReturnedError = "not_found" | "not_allowed" | "not_accepted" | "failed";
export type CancelLoanError = "not_found" | "not_open" | "failed";
