"use client";

import { useEffect, useRef, useState } from "react";
import { formatLei, settlePlan } from "@/features/dorm/lib/money";
import type { RoomBalance } from "@/features/dorm/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

export type MyBalance =
  | { kind: "settled" }
  | { kind: "receive"; amountCents: number; from: string[] }
  | { kind: "give"; transfers: { toUserId: string; toName: string; amountCents: number }[] };

/**
 * What the top of the page says to me: "Ai de primit 20 lei (de la Ana, Dan)", or one
 * "Ai de dat 10 lei lui Ion" per person I should pay, or "Ești la zi". room_balances() only gives
 * each person's total, so who pays whom comes from settlePlan().
 */
export function myBalance(balances: RoomBalance[]): MyBalance {
  const me = balances.find((balance) => balance.isMe);
  if (!me || me.balanceCents === 0) return { kind: "settled" };
  const names = new Map(balances.map((balance) => [balance.userId, balance.displayName]));
  const plan = settlePlan(balances);
  if (me.balanceCents > 0) {
    return {
      kind: "receive",
      amountCents: me.balanceCents,
      from: plan.filter((t) => t.to === me.userId).map((t) => names.get(t.from) ?? t.from),
    };
  }
  return {
    kind: "give",
    transfers: plan
      .filter((t) => t.from === me.userId)
      .map((t) => ({
        toUserId: t.to,
        toName: names.get(t.to) ?? t.to,
        amountCents: t.amountCents,
      })),
  };
}

const TOUCH = "min-h-11";

export function BalanceSummary({
  balances,
  onSettle,
}: {
  balances: RoomBalance[];
  /** Records "I gave them the money"; resolves true when it was saved. */
  onSettle: (toUserId: string, amountCents: number) => Promise<boolean>;
}) {
  const t = useMessages();
  const locale = useLocale();
  const lei = (cents: number) => formatLei(cents, locale);
  const summary = myBalance(balances);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const noRef = useRef<HTMLButtonElement>(null);

  // The confirmation is in the page: move focus to its safe choice.
  useEffect(() => {
    if (confirming) noRef.current?.focus();
  }, [confirming]);

  async function settle(toUserId: string, amountCents: number) {
    setPending(true);
    setFailed(false);
    const ok = await onSettle(toUserId, amountCents).catch(() => false);
    setPending(false);
    if (ok) setConfirming(null);
    else setFailed(true);
  }

  return (
    <section aria-label={t.dorm.expenses.balancesTitle} className="panel space-y-4 px-4 py-4">
      {summary.kind === "settled" && (
        <p className="text-lg font-semibold">{t.dorm.expenses.settled}</p>
      )}
      {summary.kind === "receive" && (
        <p className="text-lg font-semibold text-free">
          {t.dorm.expenses.toReceive(lei(summary.amountCents))}
          {summary.from.length > 0 && (
            <span className="ml-1 text-sm font-normal text-fg-muted">
              {t.dorm.expenses.fromWhom(summary.from.join(", "))}
            </span>
          )}
        </p>
      )}
      {summary.kind === "give" && (
        <ul className="space-y-3">
          {summary.transfers.map((transfer) => (
            <li key={transfer.toUserId} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-lg font-semibold text-busy">
                  {t.dorm.expenses.toGive(lei(transfer.amountCents), transfer.toName)}
                </p>
                {confirming !== transfer.toUserId && (
                  <button
                    type="button"
                    onClick={() => {
                      setFailed(false);
                      setConfirming(transfer.toUserId);
                    }}
                    className={`btn-secondary ${TOUCH}`}
                  >
                    {t.dorm.expenses.paidBack}
                  </button>
                )}
              </div>
              {confirming === transfer.toUserId && (
                <div role="group" aria-label={t.dorm.expenses.paidBack} className="space-y-2">
                  <p className="text-sm">
                    {t.dorm.expenses.confirmPaid(lei(transfer.amountCents), transfer.toName)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void settle(transfer.toUserId, transfer.amountCents)}
                      className={`btn-primary ${TOUCH}`}
                    >
                      {pending ? t.dorm.expenses.saving : t.dorm.expenses.confirmYes}
                    </button>
                    <button
                      ref={noRef}
                      type="button"
                      onClick={() => setConfirming(null)}
                      className={`btn-secondary ${TOUCH}`}
                    >
                      {t.dorm.expenses.confirmNo}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="error-text">
          {t.dorm.expenses.settleFailed}
        </p>
      )}

      <div className="space-y-1.5 border-t border-line pt-3">
        <h2 className="text-sm font-semibold">{t.dorm.expenses.balancesTitle}</h2>
        <ul className="space-y-1 text-sm">
          {balances.map((balance) => (
            <li key={balance.userId} className="flex flex-wrap justify-between gap-x-3">
              <span className={balance.isActive ? "" : "text-fg-subtle"}>
                {balance.isMe ? t.dorm.expenses.me(balance.displayName) : balance.displayName}
                {!balance.isActive && ` · ${t.dorm.expenses.left}`}
              </span>
              <span
                className={`tabular-nums ${balance.balanceCents > 0 ? "text-free" : balance.balanceCents < 0 ? "text-busy" : "text-fg-muted"}`}
              >
                {t.dorm.expenses.balance(lei(Math.abs(balance.balanceCents)), balance.balanceCents)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
