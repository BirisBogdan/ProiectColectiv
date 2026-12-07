// Frontend draft of the Module C contract, used by the mocks until the backend items land.
// TODO-42 owns features/dorm/types.ts; when it is on main, these types move there (or are
// replaced by its own) and the imports switch with features/dorm/backend.ts.

/** A typed result instead of a thrown error, so each page can show the right message. */
export type QueryResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

// ---- Session (TODO-41) ----

export interface Session {
  email: string;
  /** The part of the email before "@", like the trigger in TODO-41 fills profiles.display_name. */
  displayName: string;
}

export type SendCodeError = "not_student_email" | "failed";
export type VerifyCodeError = "invalid_code" | "failed";

// ---- Dorm and invites (TODO-42, TODO-43) ----

export interface MyDorm {
  dorm: { id: string; slug: string; name: string; campus: "hasdeu" | "economica" };
  room: { id: string; number: string; floor: number; capacity: number };
  /** Active roommates, display names only: my_roommates() never returns emails. */
  roommates: { displayName: string }[];
  isDormAdmin: boolean;
}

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

// ---- Laundry (TODO-44, TODO-45) ----

export type MachineKind = "washer" | "dryer";
export type MachineStatusValue = "working" | "out_of_order" | "retired";

export interface LaundryMachine {
  id: string;
  label: string;
  kind: MachineKind;
  status: MachineStatusValue;
}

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

export const MACHINE_ISSUE_KINDS = ["not_working", "leaking", "door_stuck", "other"] as const;
export type MachineIssueKind = (typeof MACHINE_ISSUE_KINDS)[number];
export type MachineIssueError = "already_reported" | "not_member" | "failed";
export type SetMachineStatusError = "not_dorm_admin" | "failed";

// ---- Maintenance reports (TODO-46) ----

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

// ---- Announcements (TODO-48) ----

/** The categories of announcements.category in TODO-48. */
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
  /** "Anunț oficial": only a dorm_admin can set it. */
  isOfficial: boolean;
  authorName: string;
  createdAt: string; // ISO timestamptz
  expiresAt: string; // ISO timestamptz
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
  | "not_member"
  | "invalid"
  | "not_dorm_admin"
  | "too_many_announcements"
  | "failed";
export type DeleteAnnouncementError = "not_found" | "not_allowed" | "failed";
export type AttachPhotoError = "too_large" | "failed";
export type SetReportStatusError = "not_dorm_admin" | "invalid_transition" | "failed";
