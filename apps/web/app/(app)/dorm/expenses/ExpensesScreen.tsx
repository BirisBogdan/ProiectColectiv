"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deleteExpense,
  getRoomBalances,
  getRoomExpenses,
  IS_DEMO,
  recordSettlement,
} from "@/features/dorm/backend";
import { BalanceSummary } from "@/features/dorm/components/BalanceSummary";
import { ExpenseForm } from "@/features/dorm/components/ExpenseForm";
import { formatLei } from "@/features/dorm/lib/money";
import { formatDay } from "@/features/dorm/lib/time";
import type { DeleteExpenseError, RoomBalance, RoomExpense } from "@/features/dorm/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

type Loaded =
  { member: false } | { member: true; balances: RoomBalance[]; expenses: RoomExpense[] };

const TOUCH = "min-h-11";

export function ExpensesScreen() {
  const t = useMessages();
  const locale = useLocale();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<DeleteExpenseError | null>(null);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    Promise.all([getRoomBalances(), getRoomExpenses()])
      .then(([balances, expenses]) => {
        if (disposed) return;
        setData(balances && expenses ? { member: true, balances, expenses } : { member: false });
        setFailed(false);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [version]);

  async function settle(toUserId: string, amountCents: number): Promise<boolean> {
    const result = await recordSettlement(toUserId, amountCents);
    if (result.ok) reload();
    return result.ok;
  }

  async function remove(expense: RoomExpense) {
    setBusyId(expense.id);
    setRemoveError(null);
    const result = await deleteExpense(expense.id).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setBusyId(null);
    if (!result.ok) setRemoveError(result.error);
    reload();
  }

  const names = new Map(
    data?.member ? data.balances.map((balance) => [balance.userId, balance.displayName]) : [],
  );
  const nameOf = (userId: string) => names.get(userId) ?? "?";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm" className="link text-sm">
          {t.dorm.expenses.back}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.expenses.title}</h1>
          {data?.member && !adding && (
            <button
              type="button"
              onClick={() => {
                setJustAdded(false);
                setAdding(true);
              }}
              className={`btn-primary ${TOUCH}`}
            >
              {t.dorm.expenses.add}
            </button>
          )}
        </div>
        <p className="text-sm text-fg-muted">{t.dorm.expenses.intro}</p>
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
          {t.dorm.expenses.notMember}{" "}
          <Link href="/dorm" className="link">
            {t.dorm.home.join}
          </Link>
        </p>
      )}

      {data?.member && (
        <>
          {adding && (
            <ExpenseForm
              roommates={data.balances.filter((balance) => balance.isActive)}
              onAdded={() => {
                setAdding(false);
                setJustAdded(true);
                reload();
              }}
              onCancel={() => setAdding(false)}
            />
          )}
          {justAdded && (
            <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
              {t.dorm.expenses.form.added}
            </p>
          )}

          <BalanceSummary balances={data.balances} onSettle={settle} />

          <section aria-labelledby="expenses-list" className="space-y-3">
            <h2 id="expenses-list" className="text-sm font-semibold">
              {t.dorm.expenses.listTitle}
            </h2>
            {removeError && (
              <p role="alert" className="error-text">
                {t.dorm.expenses.removeErrors[removeError]}
              </p>
            )}
            {data.expenses.length === 0 ? (
              <p className="text-sm text-fg-muted">{t.dorm.expenses.empty}</p>
            ) : (
              <ul className="panel divide-y divide-line">
                {data.expenses.map((expense) => (
                  <li key={expense.id} className="space-y-1 px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="font-medium">{expense.description}</p>
                      <p className="font-semibold tabular-nums">
                        {formatLei(expense.amountCents, locale)}
                      </p>
                    </div>
                    <p className="text-sm text-fg-muted">
                      {formatDay(expense.spentOn, locale)} ·{" "}
                      {t.dorm.expenses.paidBy(nameOf(expense.paidBy))}
                    </p>
                    <p className="text-xs text-fg-subtle">
                      {t.dorm.expenses.splitAmong(
                        expense.shares
                          .map(
                            (share) =>
                              `${nameOf(share.userId)} ${formatLei(share.shareCents, locale)}`,
                          )
                          .join(", "),
                      )}
                    </p>
                    {expense.canDelete && (
                      <button
                        type="button"
                        disabled={busyId === expense.id}
                        onClick={() => void remove(expense)}
                        className="link text-sm"
                      >
                        {busyId === expense.id ? t.dorm.expenses.removing : t.dorm.expenses.remove}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
