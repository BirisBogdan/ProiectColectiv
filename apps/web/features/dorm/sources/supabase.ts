import type { DormBackend } from "../backend-contract";
import * as announcements from "../queries/announcements";
import * as dorm from "../queries/dorm";
import * as expenses from "../queries/expenses";
import * as loans from "../queries/loans";
import * as invites from "../queries/invites";
import * as laundry from "../queries/laundry";
import * as machines from "../queries/machines";
import * as reports from "../queries/reports";

// NEXT_PUBLIC_DORM_DATA_SOURCE=supabase: the typed functions in ../queries, each with the
// session client of lib/supabase/client.ts (created on the first call, not at import).
//
// Not wired yet, so these throw a clear error instead of quietly using the mocks:
// - the session (sendCode, verifyCode, signOut, getSession): the pages' Supabase sign-in is
//   TODO-51. Until then readSession() is null, so the dorm pages send you to /login.

function notWired(name: string, item: string): never {
  throw new Error(
    `${name} is not wired to Supabase yet (${item}). Use NEXT_PUBLIC_DORM_DATA_SOURCE=mock for now.`,
  );
}

export const supabaseBackend: DormBackend = {
  IS_DEMO: false,
  DEMO_OTP: "",

  readSession: () => null,
  subscribeSession: () => () => {},
  getSession: () => null,
  sendCode: async () => notWired("sendCode", "TODO-51"),
  verifyCode: async () => notWired("verifyCode", "TODO-51"),
  signOut: async () => notWired("signOut", "TODO-51"),

  getMyDorm: () => dorm.getMyDorm(),
  leaveDormRoom: () => invites.leaveDormRoom(),
  createInvite: () => invites.createInvite(),
  redeemInvite: (code) => invites.redeemInvite(code),

  getLaundryDay: (date) => laundry.getLaundryDay(date),
  bookSlot: (machineId, startsAt) => laundry.bookSlot(machineId, startsAt),
  cancelBooking: (bookingId) => laundry.cancelBooking(bookingId),
  getMyBookings: () => laundry.getMyBookings(),
  setBookingReminder: (bookingId, remind) => laundry.setBookingReminder(bookingId, remind),
  reportMachineIssue: (machineId, kind, note) => machines.reportMachineIssue(machineId, kind, note),
  countFutureBookings: (machineId) => machines.countFutureBookings(machineId),
  setMachineStatus: (machineId, status) => machines.setMachineStatus(machineId, status),

  createReport: (input, photo) => reports.createReport(input, photo),
  attachReportPhoto: (reportId, photo) => reports.attachReportPhoto(reportId, photo),
  getMyReports: () => reports.getMyReports(),
  getDormReports: () => reports.getDormReports(),
  setReportStatus: (reportId, status) => reports.setReportStatus(reportId, status),

  getDormAnnouncements: (floorOnly) => announcements.getDormAnnouncements(floorOnly),
  countTodayAnnouncements: () => announcements.countTodayAnnouncements(),
  postAnnouncement: (input) => announcements.postAnnouncement(input),
  deleteAnnouncement: (id) => announcements.deleteAnnouncement(id),

  getRoomBalances: () => expenses.getRoomBalances(),
  getRoomExpenses: () => expenses.getRoomExpenses(),
  addExpense: (input) => expenses.addExpense(input),
  deleteExpense: (id) => expenses.deleteExpense(id),
  recordSettlement: (toUserId, amountCents) => expenses.recordSettlement(toUserId, amountCents),

  getLoanBoard: () => loans.getLoanBoard(),
  getMyLoans: () => loans.getMyLoans(),
  askToBorrow: (input) => loans.askToBorrow(input),
  offerToLend: (requestId) => loans.offerToLend(requestId),
  markReturned: (requestId) => loans.markReturned(requestId),
  cancelLoanRequest: (requestId) => loans.cancelLoanRequest(requestId),
};
