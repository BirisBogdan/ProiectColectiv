// The one place the admin pages (TODO-75) and "Cererile mele" (TODO-74) get the room request functions from. Until TODO-68..70
// are on main there is only the mock; then this file re-exports features/rooms/queries/requests.ts
// (and getMyRoles of features/core/queries/roles.ts) instead, or picks a source like
// features/dorm/backend.ts. The admin pages never import ./mock or ./queries directly.

export {
  addDemoRoomRequests,
  approveRoomRequest,
  cancelApprovedRoomRequest,
  getAdminRoomRequests,
  getMyAdminFaculties,
  rejectRoomRequest,
} from "./mock/requests";
// The student's side, for "Cererile mele" (TODO-74).
export { cancelMyRoomRequest, getMyRoomRequests, markMyRoomRequestsSeen } from "./mock/requests";
export type {
  AdminRoomRequest,
  AdminRoomRequestFilter,
  CancelRoomRequestError,
  DecideRoomRequestError,
  RoomRequest,
  RoomRequestStatus,
} from "./mock/requests";
export { DECISION_NOTE_MAX, DECISION_NOTE_MIN } from "./mock/requests";

/** True while the functions above are the mock: the admin page says so, like the dorm demo. */
export const ROOM_REQUESTS_DEMO = true;
