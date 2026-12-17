import { getMyRoles } from "@/features/core/queries/roles";
import { dormDataSource } from "@/features/dorm/lib/data-source";
import * as mock from "./mock/requests";
import * as queries from "./queries/requests";
import type {
  AdminRoomRequest,
  AdminRoomRequestFilter,
  CancelRoomRequestError,
  CreateRoomRequestInput,
  DecideRoomRequestResult,
  RoomRequestError,
  RoomRequestResult,
} from "./queries/requests";
import type { RoomRequest } from "./types";

// The one place the room request pages get their functions from: "Cere sala" (TODO-73),
// "Cererile mele" (TODO-74) and the admin pages (TODO-75). Like features/core/backend.ts, it
// follows NEXT_PUBLIC_DORM_DATA_SOURCE, because it is about the same session: unset or
// "supabase" means the RPCs of ./queries/requests.ts (TODO-69, 70) and the roles of TODO-68;
// "mock" means ./mock/requests.ts, only for the unit and end-to-end tests, which run without a
// database. The pages never import ./mock or ./queries directly.

export interface RoomRequestBackend {
  createRoomRequest(
    input: CreateRoomRequestInput,
  ): Promise<RoomRequestResult<RoomRequest, RoomRequestError>>;
  cancelMyRoomRequest(id: string): Promise<RoomRequestResult<null, CancelRoomRequestError>>;
  getMyRoomRequests(): Promise<RoomRequest[]>;
  markMyRoomRequestsSeen(): Promise<void>;
  /** The faculties the signed-in user is faculty_admin of; [] for a student or when signed out. */
  getMyAdminFaculties(): Promise<string[]>;
  getAdminRoomRequests(filter?: AdminRoomRequestFilter): Promise<AdminRoomRequest[] | null>;
  approveRoomRequest(id: string, note?: string | null): Promise<DecideRoomRequestResult>;
  rejectRoomRequest(id: string, note: string): Promise<DecideRoomRequestResult>;
  cancelApprovedRoomRequest(id: string, note: string): Promise<DecideRoomRequestResult>;
  /** Demo only: fills the mock with requests from other students. A no-op on Supabase (the seed does it). */
  addDemoRoomRequests(): void;
}

const mockBackend: RoomRequestBackend = {
  createRoomRequest: (input) => mock.createRoomRequest(input),
  cancelMyRoomRequest: (id) => mock.cancelMyRoomRequest(id),
  getMyRoomRequests: () => mock.getMyRoomRequests(),
  markMyRoomRequestsSeen: () => mock.markMyRoomRequestsSeen(),
  getMyAdminFaculties: () => mock.getMyAdminFaculties(),
  getAdminRoomRequests: (filter) => mock.getAdminRoomRequests(filter),
  approveRoomRequest: (id, note) => mock.approveRoomRequest(id, note ?? null),
  rejectRoomRequest: (id, note) => mock.rejectRoomRequest(id, note),
  cancelApprovedRoomRequest: (id, note) => mock.cancelApprovedRoomRequest(id, note),
  addDemoRoomRequests: () => mock.addDemoRoomRequests(),
};

const supabaseBackend: RoomRequestBackend = {
  createRoomRequest: (input) => queries.createRoomRequest(input),
  cancelMyRoomRequest: (id) => queries.cancelMyRoomRequest(id),
  getMyRoomRequests: () => queries.getMyRoomRequests(),
  markMyRoomRequestsSeen: () => queries.markMyRoomRequestsSeen(),
  getMyAdminFaculties: async () => (await getMyRoles()).facultyAdminOf,
  getAdminRoomRequests: (filter) => queries.getAdminRoomRequests(filter),
  approveRoomRequest: (id, note) => queries.approveRoomRequest(id, note ?? null),
  rejectRoomRequest: (id, note) => queries.rejectRoomRequest(id, note),
  cancelApprovedRoomRequest: (id, note) => queries.cancelApprovedRoomRequest(id, note),
  addDemoRoomRequests: () => {},
};

/** True while the functions below are the mock: the admin page says so, like the dorm demo. */
export const ROOM_REQUESTS_DEMO = dormDataSource() === "mock";

export const {
  createRoomRequest,
  cancelMyRoomRequest,
  getMyRoomRequests,
  markMyRoomRequestsSeen,
  getMyAdminFaculties,
  getAdminRoomRequests,
  approveRoomRequest,
  rejectRoomRequest,
  cancelApprovedRoomRequest,
  addDemoRoomRequests,
} = ROOM_REQUESTS_DEMO ? mockBackend : supabaseBackend;

export type {
  AdminRoomRequest,
  AdminRoomRequestFilter,
  CancelRoomRequestError,
  DecideRoomRequestError,
  RoomRequestError,
} from "./queries/requests";
export type { RoomRequest, RoomRequestStatus } from "./types";
export {
  CANCEL_ROOM_REQUEST_ERRORS,
  DECISION_NOTE_MAX,
  DECISION_NOTE_MIN,
  ROOM_REQUEST_ERRORS,
} from "./queries/requests";
