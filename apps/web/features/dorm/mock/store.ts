// Demo state for the Module C mocks, kept in localStorage so a refresh keeps the session,
// the room and the bookings. One shared state for every demo account in this browser, so
// signing in as admin@stud.ubbcluj.ro shows the reports a student sent a minute ago.
// Everything here goes away when features/dorm/backend.ts switches to Supabase.

import type {
  AnnouncementCategory,
  LaundryMachine,
  MachineIssueKind,
  MachineStatusValue,
  MaintenanceReport,
  Session,
} from "./types";

export const DEMO_DORM = {
  id: "dorm-demo",
  slug: "hasdeu-demo",
  name: "Căminul demo, Hașdeu",
  campus: "hasdeu",
} as const;

export interface DemoRoom {
  id: string;
  number: string;
  floor: number;
  capacity: number;
  /** Residents who are not demo accounts, display names only. */
  others: string[];
}

// 2 floors × 4 rooms, like the seed planned in TODO-42.
export const DEMO_ROOMS: DemoRoom[] = [
  { id: "room-101", number: "101", floor: 1, capacity: 4, others: ["ana.pop", "ioana.marin"] },
  { id: "room-102", number: "102", floor: 1, capacity: 3, others: ["vlad.ilie"] },
  { id: "room-103", number: "103", floor: 1, capacity: 2, others: ["mara.dobre", "radu.stan"] },
  { id: "room-104", number: "104", floor: 1, capacity: 4, others: [] },
  { id: "room-201", number: "201", floor: 2, capacity: 3, others: ["andrei.toma"] },
  { id: "room-202", number: "202", floor: 2, capacity: 4, others: ["sara.lupu", "dan.preda"] },
  { id: "room-203", number: "203", floor: 2, capacity: 2, others: ["elena.rus"] },
  { id: "room-204", number: "204", floor: 2, capacity: 4, others: ["ion.popescu"] },
];

export const DEMO_MACHINES: LaundryMachine[] = [
  { id: "machine-1", label: "Mașina 1, parter", kind: "washer", status: "working" },
  { id: "machine-2", label: "Mașina 2, parter", kind: "washer", status: "working" },
  { id: "machine-3", label: "Mașina 3, etajul 1", kind: "washer", status: "working" },
  { id: "dryer-1", label: "Uscătorul, parter", kind: "dryer", status: "working" },
];

/** Not-working reports from other residents in the last 24 h, per machine (demo). */
export const OTHERS_NOT_WORKING: Record<string, number> = { "machine-3": 3 };

export interface DemoInvite {
  code: string;
  roomId: string;
  createdBy: string | null;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revoked: boolean;
}

export interface DemoBooking {
  id: string;
  email: string;
  machineId: string;
  startsAt: string;
  endsAt: string;
  status: "active" | "cancelled";
  cancelReason: "machine_out_of_order" | null;
  /** TODO-57: missing in demo states saved before it, which count as true. */
  remind?: boolean;
}

export interface DemoIssue {
  email: string;
  machineId: string;
  kind: MachineIssueKind;
  note: string;
  createdAt: string;
}

export type DemoReport = MaintenanceReport & { email: string };

/** An announcements row (TODO-48), with the author's email that the UI never receives. */
export interface DemoAnnouncement {
  id: string;
  email: string;
  floor: number | null;
  category: AnnouncementCategory;
  title: string;
  body: string;
  isOfficial: boolean;
  createdAt: string;
  expiresAt: string;
  deletedAt: string | null;
}

/** An expenses row (TODO-49); user ids are the demo emails. */
export interface DemoExpense {
  id: string;
  roomId: string;
  paidBy: string;
  amountCents: number;
  description: string;
  spentOn: string;
  createdBy: string;
  createdAt: string;
  deletedAt: string | null;
  shares: { userId: string; shareCents: number }[];
}

/** "I gave them the money" (TODO-49 settlements). */
export interface DemoSettlement {
  id: string;
  roomId: string;
  fromUser: string;
  toUser: string;
  amountCents: number;
  createdAt: string;
}

/** A loan_requests row (TODO-50); user ids are the demo emails. */
export interface DemoLoan {
  id: string;
  requester: string;
  floor: number;
  item: string;
  note: string | null;
  neededUntil: string | null;
  status: "open" | "accepted" | "returned" | "cancelled";
  lender: string | null;
  createdAt: string;
  acceptedAt: string | null;
  returnedAt: string | null;
}

export interface DemoState {
  version: 1;
  /** Active room of each demo account, by email. */
  members: Record<string, string>;
  invites: DemoInvite[];
  bookings: DemoBooking[];
  machineStatus: Record<string, MachineStatusValue>;
  issues: DemoIssue[];
  reports: DemoReport[];
  announcements: DemoAnnouncement[];
  /** Added by TODO-55; a state saved before it has none, which means none yet. */
  expenses?: DemoExpense[];
  settlements?: DemoSettlement[];
  /** Added by TODO-56; a state saved before it gets the demo requests of mock/loans.ts. */
  loans?: DemoLoan[];
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Like the demo rows TODO-48 adds to seed.sql: one official, one per floor, and one expired
// that must never show up.
function seedAnnouncements(now: Date): DemoAnnouncement[] {
  const at = (offset: number) => new Date(now.getTime() + offset).toISOString();
  return [
    {
      id: "announcement-seed-1",
      email: "admin.camin@stud.ubbcluj.ro",
      floor: null,
      category: "water",
      title: "Oprire apă caldă joi, 09:00–13:00",
      body: "Se schimbă o țeavă la subsol. Apa rece merge normal.",
      isOfficial: true,
      createdAt: at(-5 * HOUR),
      expiresAt: at(3 * DAY),
      deletedAt: null,
    },
    {
      id: "announcement-seed-2",
      email: "ana.pop@stud.ubbcluj.ro",
      floor: 1,
      category: "noise",
      title: "Liniște după 22:00, avem sesiune",
      body: "Mulțumim! Camera 101",
      isOfficial: false,
      createdAt: at(-2 * HOUR),
      expiresAt: at(7 * DAY),
      deletedAt: null,
    },
    {
      id: "announcement-seed-3",
      email: "andrei.toma@stud.ubbcluj.ro",
      floor: 2,
      category: "event",
      title: "Seară de jocuri în sala de lectură",
      body: "Vineri de la 20:00. Aduceți ce jocuri aveți.",
      isOfficial: false,
      createdAt: at(-DAY - 3 * HOUR),
      expiresAt: at(2 * DAY),
      deletedAt: null,
    },
    {
      id: "announcement-seed-4",
      email: "elena.rus@stud.ubbcluj.ro",
      floor: null,
      category: "lost_found",
      title: "Am găsit o cheie la spălătorie",
      body: "Expirat: nu trebuie să apară în listă.",
      isOfficial: false,
      createdAt: at(-8 * DAY),
      expiresAt: at(-DAY),
      deletedAt: null,
    },
  ];
}

function seed(now: Date): DemoState {
  const at = (offset: number) => new Date(now.getTime() + offset).toISOString();
  return {
    version: 1,
    members: {},
    invites: [
      // The demo code from TODO-43, plus one for each error worth seeing.
      {
        code: "DEMO2026",
        roomId: "room-204",
        createdBy: null,
        expiresAt: at(30 * DAY),
        maxUses: 3,
        uses: 0,
        revoked: false,
      },
      {
        code: "EXPIRAT6",
        roomId: "room-104",
        createdBy: null,
        expiresAt: at(-DAY),
        maxUses: 4,
        uses: 0,
        revoked: false,
      },
      {
        code: "REVOCAT6",
        roomId: "room-104",
        createdBy: null,
        expiresAt: at(7 * DAY),
        maxUses: 4,
        uses: 0,
        revoked: true,
      },
      {
        code: "FOLOSIT6",
        roomId: "room-104",
        createdBy: null,
        expiresAt: at(7 * DAY),
        maxUses: 1,
        uses: 1,
        revoked: false,
      },
      {
        code: "PLINA226",
        roomId: "room-103",
        createdBy: null,
        expiresAt: at(7 * DAY),
        maxUses: 2,
        uses: 0,
        revoked: false,
      },
    ],
    bookings: [],
    machineStatus: {},
    issues: [],
    reports: [
      {
        id: "report-seed-1",
        email: "elena.rus@stud.ubbcluj.ro",
        category: "heating",
        description: "Caloriferul din camera 203 e rece de două zile.",
        location: null,
        roomNumber: "203",
        photoPath: null,
        status: "in_progress",
        createdAt: at(-3 * DAY),
        statusChangedAt: at(-2 * DAY),
      },
      {
        id: "report-seed-2",
        email: "vlad.ilie@stud.ubbcluj.ro",
        category: "plumbing",
        description: "Curge apa la chiuveta din baia de la etajul 1.",
        location: "Baia de la etajul 1",
        roomNumber: null,
        photoPath: null,
        status: "sent",
        createdAt: at(-DAY / 2),
        statusChangedAt: at(-DAY / 2),
      },
    ],
    announcements: seedAnnouncements(now),
  };
}

const STATE_KEY = "ubb.demo.dorm";
const SESSION_KEY = "ubb.demo.session";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // storage blocked
  }
}

let memoryState: DemoState | null = null;

export function readState(now = new Date()): DemoState {
  const raw = storage()?.getItem(STATE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DemoState;
      // A demo state saved before TODO-54 has no announcements: add the demo ones and keep
      // the rest (room, bookings, reports), instead of a new version that would reset it all.
      if (parsed.version === 1) {
        parsed.announcements ??= seedAnnouncements(now);
        return parsed;
      }
    } catch {
      // Broken demo state: start again.
    }
  }
  return memoryState ?? (memoryState = seed(now));
}

export function writeState(state: DemoState): void {
  memoryState = state;
  storage()?.setItem(STATE_KEY, JSON.stringify(state));
}

/** Clears the demo data (tests, and anyone who wants the demo from scratch). */
export function resetDemo(): void {
  memoryState = null;
  storage()?.removeItem(STATE_KEY);
  storage()?.removeItem(SESSION_KEY);
  notifySession();
}

// ---- Session as an external store, like lib/i18n/use-locale.ts ----

const sessionListeners = new Set<() => void>();

function notifySession() {
  sessionListeners.forEach((listener) => listener());
}

export function subscribeSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    sessionListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// useSyncExternalStore wants the same object while nothing changed.
let cachedRaw: string | null | undefined;
let cachedSession: Session | null = null;

export function readSession(): Session | null {
  const raw = storage()?.getItem(SESSION_KEY) ?? null;
  if (raw === cachedRaw) return cachedSession;
  cachedRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    cachedSession =
      parsed &&
      typeof parsed === "object" &&
      "email" in parsed &&
      typeof parsed.email === "string" &&
      "displayName" in parsed &&
      typeof parsed.displayName === "string"
        ? { email: parsed.email, displayName: parsed.displayName }
        : null;
  } catch {
    cachedSession = null;
  }
  return cachedSession;
}

export function writeSession(session: Session | null): void {
  if (session) storage()?.setItem(SESSION_KEY, JSON.stringify(session));
  else storage()?.removeItem(SESSION_KEY);
  notifySession();
}

/** Demo rule only: an account whose email starts with "admin" is the dorm_admin. */
export function isDemoDormAdmin(email: string): boolean {
  return email.toLowerCase().startsWith("admin");
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A short wait, so loading states show up in the demo as they will with Supabase. */
export function latency(ms = 200): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
