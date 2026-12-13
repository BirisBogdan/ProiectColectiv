// Demo version of ../queries/account.ts: the rules of delete_my_account (TODO-62) on the demo
// data. What is only yours goes; what others still need stays under "Fost rezident".

import {
  latency,
  readSession,
  readState,
  writeSession,
  writeState,
} from "@/features/dorm/mock/store";
import type { AccountResult, DeleteAccountError } from "../queries/account";
import { forgetConsent } from "./consents";

/** The demo shows the part before "@" as the name, so this reads "Fost rezident". */
export const DELETED_USER = "Fost rezident@sters.invalid";

export async function deleteMyAccount(): Promise<AccountResult<null, DeleteAccountError>> {
  await latency();
  const session = readSession();
  if (!session) return { ok: false, error: "not_signed_in" };
  const { email } = session;
  const state = readState();
  const anonymous = (user: string) => (user === email ? DELETED_USER : user);
  const members = { ...state.members };
  delete members[email];

  writeState({
    ...state,
    members,
    invites: state.invites.filter((invite) => invite.createdBy !== email),
    bookings: state.bookings.filter((booking) => booking.email !== email),
    issues: state.issues.filter((issue) => issue.email !== email),
    loans: state.loans?.filter((loan) => loan.requester !== email && loan.lender !== email),
    announcements: state.announcements
      .filter((row) => row.email !== email || row.isOfficial)
      .map((row) => ({ ...row, email: anonymous(row.email) })),
    reports: state.reports.map((report) =>
      report.email === email ? { ...report, email: DELETED_USER, photoPath: null } : report,
    ),
    expenses: state.expenses?.map((row) => ({
      ...row,
      paidBy: anonymous(row.paidBy),
      createdBy: anonymous(row.createdBy),
      shares: row.shares.map((share) => ({ ...share, userId: anonymous(share.userId) })),
    })),
    settlements: state.settlements?.map((row) => ({
      ...row,
      fromUser: anonymous(row.fromUser),
      toUser: anonymous(row.toUser),
    })),
  });
  forgetConsent(email);
  writeSession(null);
  return { ok: true, data: null };
}
