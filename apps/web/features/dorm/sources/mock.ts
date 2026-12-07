import type { DormBackend } from "../backend-contract";
import * as announcements from "../mock/announcements";
import * as auth from "../mock/auth";
import * as dorm from "../mock/dorm";
import * as expenses from "../mock/expenses";
import * as loans from "../mock/loans";
import * as invites from "../mock/invites";
import * as laundry from "../mock/laundry";
import * as reports from "../mock/reports";
import { readSession, subscribeSession } from "../mock/store";

// NEXT_PUBLIC_DORM_DATA_SOURCE=mock (the default): the demo mocks, state in localStorage.
// The wrappers drop the mocks' optional clock argument, so the pages cannot pass one.

export const mockBackend: DormBackend = {
  IS_DEMO: true,
  DEMO_OTP: auth.DEMO_OTP,

  readSession,
  subscribeSession,
  getSession: () => auth.getSession(),
  sendCode: (email) => auth.sendCode(email),
  verifyCode: (email, code) => auth.verifyCode(email, code),
  signOut: () => auth.signOut(),

  getMyDorm: () => dorm.getMyDorm(),
  leaveDormRoom: () => dorm.leaveDormRoom(),
  createInvite: () => invites.createInvite(),
  redeemInvite: (code) => invites.redeemInvite(code),

  getLaundryDay: (date) => laundry.getLaundryDay(date),
  bookSlot: (machineId, startsAt) => laundry.bookSlot(machineId, startsAt),
  cancelBooking: (bookingId) => laundry.cancelBooking(bookingId),
  getMyBookings: () => laundry.getMyBookings(),
  setBookingReminder: (bookingId, remind) => laundry.setBookingReminder(bookingId, remind),
  reportMachineIssue: (machineId, kind, note) => laundry.reportMachineIssue(machineId, kind, note),
  countFutureBookings: (machineId) => laundry.countFutureBookings(machineId),
  setMachineStatus: (machineId, status) => laundry.setMachineStatus(machineId, status),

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
