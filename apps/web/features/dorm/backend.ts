import { dormDataSource } from "./lib/data-source";
import { mockBackend } from "./sources/mock";
import { supabaseBackend } from "./sources/supabase";

// The one place the dorm pages get their data from. NEXT_PUBLIC_DORM_DATA_SOURCE picks the
// source (./lib/data-source.ts): the demo mocks by default, or "supabase" for ./queries.
// The pages import from here only, never from ./mock or ./queries. What a source must offer
// is ./backend-contract.ts; a new feature adds its functions there and to both sources.

export type { DormBackend } from "./backend-contract";

export const DORM_DATA_SOURCE = dormDataSource();

const backend = DORM_DATA_SOURCE === "supabase" ? supabaseBackend : mockBackend;

export const {
  IS_DEMO,
  DEMO_OTP,
  readSession,
  subscribeSession,
  getSession,
  sendCode,
  verifyCode,
  signOut,
  getMyDorm,
  leaveDormRoom,
  createInvite,
  redeemInvite,
  getLaundryDay,
  bookSlot,
  cancelBooking,
  getMyBookings,
  setBookingReminder,
  reportMachineIssue,
  countFutureBookings,
  setMachineStatus,
  createReport,
  attachReportPhoto,
  getMyReports,
  getDormReports,
  setReportStatus,
  getDormAnnouncements,
  countTodayAnnouncements,
  postAnnouncement,
  deleteAnnouncement,
  getRoomBalances,
  getRoomExpenses,
  addExpense,
  deleteExpense,
  recordSettlement,
  getLoanBoard,
  getMyLoans,
  askToBorrow,
  offerToLend,
  markReturned,
  cancelLoanRequest,
} = backend;
