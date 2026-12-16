export type RoomStatus = "free" | "occupied" | "unknown";

export interface Building {
  id: string; // ex. "fmi-central"
  name: string; // ex. "Clădirea Centrală"
  faculty: "FMI" | "FSEGA";
  address: string;
}

export interface Room {
  id: string; // ex. "c-510"
  buildingId: string;
  code: string; // codul din orar, ex. "C510"
  // null = not checked yet (the real catalog, TODO-28): never guessed, never shown as a number.
  floor: number | null;
  capacity: number | null;
  hasOutlets: boolean; // prize
  hasProjector: boolean;
}

export interface ScheduleEntry {
  roomId: string;
  day: 1 | 2 | 3 | 4 | 5 | 6 | 7; // 1 = luni ... 7 = duminică
  start: string; // "HH:MM", ora României
  end: string; // "HH:MM"
  subject: string; // ex. "Structuri de date și algoritmi"
  group: string; // ex. "Seminar 211"
  weeks?: "odd" | "even"; // doar în săptămânile impare / pare; lipsa câmpului = în fiecare săptămână
  // "approved_request" = o cerere aprobată de decanat (TODO-71): doar intervalul, niciodată cine sau
  // de ce a cerut. Lipsa câmpului = "class".
  kind?: "class" | "approved_request";
}

export interface StatusResult {
  status: RoomStatus;
  until: string | null; // "HH:MM": ocupată până la / liberă până la; null = toată ziua
}

/** What a report is about (room_reports.kind in the database). */
export type RoomReportKind = "occupied" | "projector" | "outlets" | "wrong_schedule" | "other";

/** How many unresolved reports of one kind the room has (room_recent_reports). */
export interface RecentReport {
  kind: RoomReportKind;
  count: number;
}

export interface RoomWithStatus extends Room, StatusResult {
  buildingName: string;
  activeCheckins: number; // câte check-in-uri neexpirate are sala acum
  // Doar tipurile cu cel puțin un raport nerezolvat; nu schimbă `status` (CLAUDE.md §4).
  recentReports: RecentReport[];
}

/** A start–end pair, "HH:MM" in Romanian time. */
export interface TimeRange {
  start: string;
  end: string;
}

/** A row of GET /api/rooms: the room plus when it has classes today, for the day strip. */
export interface RoomListItem extends RoomWithStatus {
  today: TimeRange[]; // sorted by start
}

export interface RoomDetail {
  room: RoomWithStatus;
  today: ScheduleEntry[]; // sortate după start
}

export interface Checkin {
  id: string;
  roomId: string;
  createdAt: string; // ISO 8601
  expiresAt: string; // ISO 8601
}

export interface PlacedRoom extends RoomWithStatus {
  row: number; // de la 1
  col: number; // de la 1 la 3
}

export interface BuildingFloor {
  floor: number;
  rooms: PlacedRoom[];
}

export interface BuildingPlan {
  building: Building;
  floors: BuildingFloor[]; // sortate crescător după floor
}

/** Status of a room request; "expired" is computed on read for past pending rows (TODO-69). */
export type RoomRequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "expired";

/** A room request as seen by the student who submitted it (TODO-69). */
export interface RoomRequest {
  id: string;
  roomId: string;
  roomCode: string;
  buildingName: string;
  facultyId: string;
  startsAt: string; // ISO 8601
  endsAt: string; // ISO 8601
  attendees: number;
  reason: string;
  status: RoomRequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  studentSeenAt: string | null;
  createdAt: string; // ISO 8601
}
