import type {
  Announcement,
  AttachPhotoError,
  BookError,
  CancelBookingError,
  CreateInviteError,
  CreateReportError,
  DeleteAnnouncementError,
  DormInvite,
  LaundryBooking,
  LaundryMachineDay,
  MachineIssueError,
  MachineIssueKind,
  MachineStatusValue,
  MaintenanceReport,
  MyDorm,
  NewAnnouncement,
  NewReport,
  PostAnnouncementError,
  QueryResult,
  RedeemError,
  ReportStatus,
  SendCodeError,
  Session,
  SetMachineStatusError,
  SetReminderError,
  SetReportStatusError,
  VerifyCodeError,
} from "./mock/types";
import type {
  AddExpenseError,
  AskToBorrowError,
  CancelLoanError,
  DeleteExpenseError,
  LeaveDormError,
  LoanBoardEntry,
  MarkReturnedError,
  MyLoan,
  NewExpense,
  NewLoanRequest,
  OfferToLendError,
  RecordSettlementError,
  RoomBalance,
  RoomExpense,
} from "./types";

// What the dorm pages may call, as they call it: no Supabase client, no clock argument.
// Both sources implement it (./sources/mock.ts and ./sources/supabase.ts), and
// ./backend.ts picks one with NEXT_PUBLIC_DORM_DATA_SOURCE. A new feature (expenses TODO-55,
// loans TODO-56, ...) adds its functions here, then to both sources; the compiler says which
// source is still missing one.

export interface DormBackend {
  /** True on the demo mocks: the pages show the demo hints (code 123456, demo invite codes). */
  readonly IS_DEMO: boolean;
  /** The code the demo sign-in accepts; only shown when IS_DEMO. */
  readonly DEMO_OTP: string;

  // Session (TODO-41, 51)
  /** The signed-in user; null when signed out; undefined while it is not known yet. */
  readSession(): Session | null | undefined;
  subscribeSession(listener: () => void): () => void;
  getSession(): Session | null;
  /** `next` is where the magic link in the email lands after /auth/callback. */
  sendCode(email: string, next?: string): Promise<QueryResult<null, SendCodeError>>;
  verifyCode(email: string, code: string): Promise<QueryResult<Session, VerifyCodeError>>;
  signOut(): Promise<void>;

  // Dorm and invites (TODO-42, 43)
  getMyDorm(): Promise<MyDorm | null>;
  leaveDormRoom(): Promise<QueryResult<null, LeaveDormError>>;
  createInvite(): Promise<QueryResult<DormInvite, CreateInviteError>>;
  redeemInvite(code: string): Promise<QueryResult<{ roomId: string }, RedeemError>>;

  // Laundry (TODO-44, 45)
  getLaundryDay(date: string): Promise<QueryResult<LaundryMachineDay[], "not_member">>;
  bookSlot(machineId: string, startsAt: string): Promise<QueryResult<LaundryBooking, BookError>>;
  cancelBooking(bookingId: string): Promise<QueryResult<null, CancelBookingError>>;
  getMyBookings(): Promise<LaundryBooking[]>;
  setBookingReminder(
    bookingId: string,
    remind: boolean,
  ): Promise<QueryResult<null, SetReminderError>>;
  reportMachineIssue(
    machineId: string,
    kind: MachineIssueKind,
    note: string,
  ): Promise<QueryResult<null, MachineIssueError>>;
  countFutureBookings(machineId: string): Promise<number>;
  setMachineStatus(
    machineId: string,
    status: MachineStatusValue,
  ): Promise<QueryResult<null, SetMachineStatusError>>;

  // Maintenance reports (TODO-46)
  createReport(
    input: NewReport,
    photo: Blob | null,
  ): Promise<
    QueryResult<
      { report: MaintenanceReport; photoError: AttachPhotoError | null },
      CreateReportError
    >
  >;
  attachReportPhoto(
    reportId: string,
    photo: Blob,
  ): Promise<QueryResult<{ photoPath: string }, AttachPhotoError>>;
  getMyReports(): Promise<MaintenanceReport[]>;
  getDormReports(): Promise<MaintenanceReport[] | null>;
  setReportStatus(
    reportId: string,
    status: ReportStatus,
  ): Promise<QueryResult<null, SetReportStatusError>>;

  // Announcements (TODO-48)
  getDormAnnouncements(floorOnly: boolean): Promise<Announcement[] | null>;
  countTodayAnnouncements(): Promise<number>;
  postAnnouncement(
    input: NewAnnouncement,
  ): Promise<QueryResult<Announcement, PostAnnouncementError>>;
  deleteAnnouncement(id: string): Promise<QueryResult<null, DeleteAnnouncementError>>;

  // Room expenses (TODO-49, 55). Amounts in bani; the app only keeps notes, no money moves.
  getRoomBalances(): Promise<RoomBalance[] | null>;
  getRoomExpenses(): Promise<RoomExpense[] | null>;
  addExpense(input: NewExpense): Promise<QueryResult<{ id: string }, AddExpenseError>>;
  deleteExpense(id: string): Promise<QueryResult<null, DeleteExpenseError>>;
  recordSettlement(
    toUserId: string,
    amountCents: number,
  ): Promise<QueryResult<{ id: string }, RecordSettlementError>>;

  // Lending between neighbours (TODO-50, 56).
  getLoanBoard(): Promise<LoanBoardEntry[] | null>;
  getMyLoans(): Promise<MyLoan[]>;
  askToBorrow(input: NewLoanRequest): Promise<QueryResult<{ id: string }, AskToBorrowError>>;
  offerToLend(requestId: string): Promise<QueryResult<null, OfferToLendError>>;
  markReturned(requestId: string): Promise<QueryResult<null, MarkReturnedError>>;
  cancelLoanRequest(requestId: string): Promise<QueryResult<null, CancelLoanError>>;
}
