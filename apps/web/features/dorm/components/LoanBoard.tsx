"use client";

import { formatDateTime } from "@/features/dorm/lib/time";
import type { LoanBoardEntry, MyLoan } from "@/features/dorm/types";
import type { Messages } from "@/lib/i18n/messages";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

type LoanTexts = Messages["dorm"]["loans"];

/** On the board: "Îl am eu" for someone else's request, "Anulează" for mine. */
export function boardAction(entry: LoanBoardEntry): "offer" | "cancel" {
  return entry.isMine ? "cancel" : "offer";
}

/**
 * The one button a loan of mine gets, by who I am in it: the borrower can cancel an open
 * request, the lender confirms an accepted one came back (mark_returned). Nothing else.
 */
export function myLoanAction(loan: MyLoan): "cancel" | "returned" | null {
  if (loan.role === "borrower" && loan.status === "open") return "cancel";
  if (loan.role === "lender" && loan.status === "accepted") return "returned";
  return null;
}

/** "Ion, camera 214": the other person for the handover, display name and room only. */
export function otherPerson(loan: MyLoan, t: LoanTexts): string {
  const name = loan.otherName ?? "?";
  return loan.otherRoomNumber ? `${name}, ${t.room(loan.otherRoomNumber)}` : name;
}

/** The status, written out, from my side of the loan. */
export function myLoanStatus(loan: MyLoan, t: LoanTexts): string {
  if (loan.role === "borrower") {
    if (loan.status === "open") return t.status.waiting;
    if (loan.status === "accepted") return t.status.lentToMe(otherPerson(loan, t));
    return t.status.returnedToThem;
  }
  if (loan.status === "accepted") return t.status.lentByMe(otherPerson(loan, t));
  return t.status.backWithMe;
}

const TOUCH = "min-h-11";

export interface LoanBoardProps {
  board: LoanBoardEntry[];
  myLoans: MyLoan[];
  /** The request a button is working on, so it can show "Se salvează…". */
  busyId: string | null;
  onOffer: (requestId: string) => void;
  onCancel: (requestId: string) => void;
  onReturned: (requestId: string) => void;
}

export function LoanBoard({
  board,
  myLoans,
  busyId,
  onOffer,
  onCancel,
  onReturned,
}: LoanBoardProps) {
  const t = useMessages();
  const l = t.dorm.loans;
  const locale = useLocale();
  const borrowed = myLoans.filter((loan) => loan.role === "borrower");
  const lent = myLoans.filter((loan) => loan.role === "lender");

  function button(requestId: string, action: "offer" | "cancel" | "returned") {
    const busy = busyId === requestId;
    const label = action === "offer" ? l.offer : action === "cancel" ? l.cancel : l.returned;
    const run = action === "offer" ? onOffer : action === "cancel" ? onCancel : onReturned;
    return (
      <button
        type="button"
        disabled={busyId !== null}
        onClick={() => run(requestId)}
        className={`${action === "cancel" ? "btn-secondary" : "btn-primary"} ${TOUCH}`}
      >
        {busy ? l.working : label}
      </button>
    );
  }

  function loanList(loans: MyLoan[], empty: string) {
    if (loans.length === 0) return <p className="text-sm text-fg-muted">{empty}</p>;
    return (
      <ul className="panel divide-y divide-line">
        {loans.map((loan) => {
          const action = myLoanAction(loan);
          return (
            <li
              key={loan.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="space-y-0.5">
                <p className="font-medium">{loan.item}</p>
                <p
                  className={`text-sm ${loan.status === "accepted" ? "font-medium text-fg" : "text-fg-muted"}`}
                >
                  {myLoanStatus(loan, l)}
                </p>
              </div>
              {action && button(loan.id, action)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="loans-board" className="space-y-3">
        <h2 id="loans-board" className="text-sm font-semibold">
          {l.boardTitle}
        </h2>
        {board.length === 0 ? (
          <p className="text-sm text-fg-muted">{l.boardEmpty}</p>
        ) : (
          <ul className="panel divide-y divide-line">
            {board.map((entry) => (
              <li key={entry.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium break-words">{entry.item}</p>
                    <p className="text-sm text-fg-muted">
                      {entry.isMine ? l.mine : l.by(entry.requesterName)}
                      {entry.floor !== null && ` · ${l.floor(entry.floor)}`}
                    </p>
                  </div>
                  {button(entry.id, boardAction(entry))}
                </div>
                {entry.note && <p className="text-sm break-words">{entry.note}</p>}
                <p className="text-xs text-fg-subtle">
                  {entry.neededUntil
                    ? `${l.neededUntil(formatDateTime(entry.neededUntil, locale))} · `
                    : ""}
                  {l.expires(formatDateTime(entry.expiresAt, locale))}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="loans-mine" className="space-y-3">
        <h2 id="loans-mine" className="text-sm font-semibold">
          {l.myRequestsTitle}
        </h2>
        {loanList(borrowed, l.myRequestsEmpty)}
      </section>

      <section aria-labelledby="loans-lent" className="space-y-3">
        <h2 id="loans-lent" className="text-sm font-semibold">
          {l.lentTitle}
        </h2>
        {loanList(lent, l.lentEmpty)}
      </section>
    </div>
  );
}
