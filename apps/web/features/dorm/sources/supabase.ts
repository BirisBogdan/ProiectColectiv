import type { DormBackend } from "../backend-contract";
import * as announcements from "../queries/announcements";
import * as auth from "../queries/auth";
import * as dorm from "../queries/dorm";
import * as expenses from "../queries/expenses";
import * as loans from "../queries/loans";
import * as invites from "../queries/invites";
import * as laundry from "../queries/laundry";
import * as machines from "../queries/machines";
import * as reports from "../queries/reports";

// NEXT_PUBLIC_DORM_DATA_SOURCE=supabase: the typed functions in ../queries, each with the
// session client of lib/supabase/client.ts (created on the first call, not at import).

export const supabaseBackend: DormBackend = {
  IS_DEMO: false,
  DEMO_OTP: "",

  readSession: auth.readSession,
  subscribeSession: auth.subscribeSession,
  getSession: () => auth.getSession(),
  sendCode: (email, next) => auth.sendCode(email, next),
  verifyCode: (email, code) => auth.verifyCode(email, code),
  signOut: () => auth.signOut(),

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
