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
