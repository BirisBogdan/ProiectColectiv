"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  cancelLoanRequest,
  getLoanBoard,
  getMyLoans,
  IS_DEMO,
  markReturned,
  offerToLend,
} from "@/features/dorm/backend";
import { LoanBoard } from "@/features/dorm/components/LoanBoard";
import { LoanRequestForm } from "@/features/dorm/components/LoanRequestForm";
import type {
  CancelLoanError,
  LoanBoardEntry,
  MarkReturnedError,
  MyLoan,
  OfferToLendError,
} from "@/features/dorm/types";
import { useMessages } from "@/lib/i18n/use-locale";

type Loaded = { member: false } | { member: true; board: LoanBoardEntry[]; myLoans: MyLoan[] };
type ActionError = OfferToLendError | CancelLoanError | MarkReturnedError;
type Notice = "sent" | "offered" | null;

const TOUCH = "min-h-11";

export function LoansScreen() {
  const t = useMessages();
  const l = t.dorm.loans;
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    Promise.all([getLoanBoard(), getMyLoans()])
      .then(([board, myLoans]) => {
        if (disposed) return;
        setData(board ? { member: true, board, myLoans } : { member: false });
        setFailed(false);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [version]);

  async function act(
    requestId: string,
    run: (id: string) => Promise<{ ok: true } | { ok: false; error: ActionError }>,
    done: Notice = null,
  ) {
    setBusyId(requestId);
    setActionError(null);
    setNotice(null);
    const result = await run(requestId).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setBusyId(null);
    if (result.ok) setNotice(done);
    else setActionError(result.error);
    reload();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm" className="link text-sm">
          {l.back}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{l.title}</h1>
          {data?.member && !asking && (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setAsking(true);
              }}
              className={`btn-primary ${TOUCH}`}
            >
              {l.ask}
            </button>
          )}
        </div>
        <p className="text-sm text-fg-muted">{l.intro}</p>
      </div>

      {failed && !data && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.dorm.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {t.dorm.retry}
          </button>
        </div>
      )}
      {!failed && !data && <p className="note">{t.dorm.loading}</p>}

      {data && !data.member && (
        <p className="panel px-4 py-4 text-sm text-fg-muted">
          {l.notMember}{" "}
          <Link href="/dorm" className="link">
            {t.dorm.home.join}
          </Link>
        </p>
      )}

      {data?.member && (
        <>
          {asking && (
            <LoanRequestForm
              onSent={() => {
                setAsking(false);
                setNotice("sent");
                reload();
              }}
              onCancel={() => setAsking(false)}
            />
          )}
          {notice && (
            <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
              {notice === "sent" ? l.form.sent : l.offered}
            </p>
          )}
          {actionError && (
            <p role="alert" className="error-text">
              {l.actionErrors[actionError]}
            </p>
          )}
          <LoanBoard
            board={data.board}
            myLoans={data.myLoans}
            busyId={busyId}
            onOffer={(id) => void act(id, offerToLend, "offered")}
            onCancel={(id) => void act(id, cancelLoanRequest)}
            onReturned={(id) => void act(id, markReturned)}
          />
        </>
      )}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
