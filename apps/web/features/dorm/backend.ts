// The one place the dorm pages get their data from. Today: the demo mocks in ./mock, which
// keep their state in localStorage. When TODO-41..46 (and TODO-48 for announcements) are on
// main, each line switches to the typed functions in ./queries (same names and signatures), and
// ./mock goes away.

export {
  countTodayAnnouncements,
  deleteAnnouncement,
  getDormAnnouncements,
  postAnnouncement,
} from "./mock/announcements";
export { DEMO_OTP, getSession, sendCode, signOut, verifyCode } from "./mock/auth";
export { getMyDorm, leaveDormRoom } from "./mock/dorm";
export { createInvite, redeemInvite } from "./mock/invites";
export {
  bookSlot,
  cancelBooking,
  countFutureBookings,
  getLaundryDay,
  getMyBookings,
  reportMachineIssue,
  setMachineStatus,
} from "./mock/laundry";
export {
  attachReportPhoto,
  createReport,
  getDormReports,
  getMyReports,
  setReportStatus,
} from "./mock/reports";
export { readSession, subscribeSession } from "./mock/store";

/** True while the pages run on the demo mocks; shows the demo hints (code 123456, etc.). */
export const IS_DEMO = true;
