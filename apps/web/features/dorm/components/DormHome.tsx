"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  countTodayAnnouncements,
  getLoanBoard,
  getRoomBalances,
  leaveDormRoom,
} from "@/features/dorm/backend";
import { InviteButton } from "@/features/dorm/components/InviteButton";
import { formatLei } from "@/features/dorm/lib/money";
import type { MyDorm } from "@/features/dorm/mock/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";

// One card per dorm page. TODO-54..56 each add one line here when their page lands.
const CARDS = [
  { href: "/dorm/laundry", key: "laundry" },
  { href: "/dorm/reports", key: "reports" },
  { href: "/dorm/announcements", key: "announcements" },
  { href: "/dorm/expenses", key: "expenses" },
  { href: "/dorm/loans", key: "loans" },
] as const;

export function DormHome({ dorm, onLeft }: { dorm: MyDorm; onLeft: () => void }) {
  const t = useMessages();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const stayRef = useRef<HTMLButtonElement>(null);
  // "N anunțuri noi azi" on the announcements card (TODO-54); null until it is known, or if
  // it fails: the card still works without it.
  const [newToday, setNewToday] = useState<number | null>(null);
  // My balance on the expenses card (TODO-55); null until known, or if it fails.
  const locale = useLocale();
  const [myBalanceCents, setMyBalanceCents] = useState<number | null>(null);
  // Open requests from neighbours on my floor, on the loans card (TODO-56).
  const [floorRequests, setFloorRequests] = useState<number | null>(null);

  useEffect(() => {
    let disposed = false;
    countTodayAnnouncements()
      .then((count) => !disposed && setNewToday(count))
      .catch(() => {});
    getRoomBalances()
      .then((balances) => {
        const mine = balances?.find((balance) => balance.isMe);
        if (!disposed && mine) setMyBalanceCents(mine.balanceCents);
      })
      .catch(() => {});
    getLoanBoard()
      .then((board) => {
        if (disposed || !board) return;
        setFloorRequests(
          board.filter((entry) => entry.floor === dorm.room.floor && !entry.isMine).length,
        );
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [dorm.room.floor]);

  // The confirmation is in the page (no window.confirm): move focus to its safe choice.
  useEffect(() => {
    if (confirming) stayRef.current?.focus();
  }, [confirming]);

  async function leave() {
    setPending(true);
    setFailed(false);
    const result = await leaveDormRoom().catch(() => ({ ok: false as const }));
    setPending(false);
    if (result.ok) onLeft();
    else setFailed(true);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-sm text-fg-muted">{dorm.dorm.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t.dorm.home.room(dorm.room.number)}
          <span className="ml-2 text-base font-normal text-fg-subtle">
            · {t.dorm.home.floor(dorm.room.floor)}
          </span>
        </h1>
        {dorm.isDormAdmin && (
          <p className="inline-flex rounded-md border border-line-strong px-2 py-0.5 text-xs font-medium text-fg-muted">
            {t.dorm.home.admin}
          </p>
        )}
      </header>

      <ul className="grid gap-3 sm:grid-cols-2">
        {CARDS.map(({ href, key }) => (
          <li key={href}>
            <Link
              href={href}
              className="panel block h-full space-y-1 px-4 py-4 transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
            >
              <span className="block font-semibold">{t.dorm.home.cards[key].title} →</span>
              <span className="block text-sm text-fg-muted">{t.dorm.home.cards[key].text}</span>
              {key === "announcements" && newToday !== null && (
                <span
                  className={`block text-sm ${newToday > 0 ? "font-medium text-fg" : "text-fg-subtle"}`}
                >
                  {t.dorm.announcements.newToday(newToday)}
                </span>
              )}
              {key === "expenses" && myBalanceCents !== null && (
                <span
                  className={`block text-sm ${myBalanceCents === 0 ? "text-fg-subtle" : "font-medium text-fg"}`}
                >
                  {t.dorm.expenses.cardBalance(
                    myBalanceCents,
                    formatLei(Math.abs(myBalanceCents), locale),
                  )}
                </span>
              )}
              {key === "loans" && floorRequests !== null && (
                <span
                  className={`block text-sm ${floorRequests > 0 ? "font-medium text-fg" : "text-fg-subtle"}`}
                >
                  {t.dorm.loans.cardOpen(floorRequests)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">{t.dorm.home.roommates}</h2>
        {dorm.roommates.length === 0 ? (
          <p className="text-sm text-fg-muted">{t.dorm.home.noRoommates}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {dorm.roommates.map((mate) => (
              <li key={mate.displayName} className="rounded-md bg-surface-2 px-2.5 py-1 text-sm">
                {mate.displayName}
              </li>
            ))}
          </ul>
        )}
      </section>

      <InviteButton />

      <section className="border-t border-line pt-5">
        {!confirming ? (
          <button type="button" onClick={() => setConfirming(true)} className="link text-sm">
            {t.dorm.home.leave}
          </button>
        ) : (
          <div role="group" aria-label={t.dorm.home.leave} className="panel space-y-3 px-4 py-4">
            <p className="text-sm">{t.dorm.home.leaveConfirm}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => void leave()}
                className={`btn ${TOUCH} border border-busy/50 text-busy hover:bg-busy/10`}
              >
                {t.dorm.home.leaveYes}
              </button>
              <button
                ref={stayRef}
                type="button"
                onClick={() => setConfirming(false)}
                className={`btn-secondary ${TOUCH}`}
              >
                {t.dorm.home.leaveNo}
              </button>
            </div>
            {failed && (
              <p role="alert" className="error-text">
                {t.dorm.home.leaveFailed}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
