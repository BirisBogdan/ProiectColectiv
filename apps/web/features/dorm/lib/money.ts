// Amounts for the room expenses (TODO-55), always in bani (1/100 leu) as integers, like the
// expenses tables of TODO-49, so nothing is lost to rounding. The app only keeps notes: no money
// moves through it (CLAUDE.md §1).

/** Same limits as add_expense and record_settlement: 1 ban to 100 000 lei. */
export const MIN_CENTS = 1;
export const MAX_CENTS = 10_000_000;

/**
 * What a student types into "Suma", in bani, or null if it is not a valid amount. Accepts a comma
 * or a point and at most two decimals: "12,50", "12.5", "12". Rejects "abc", "0", "-3", "1.234,50"
 * and anything over 100 000 lei.
 */
export function parseLei(input: string): number | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= MIN_CENTS && cents <= MAX_CENTS ? cents : null;
}

/** 1250 -> "12,50 lei" in Romanian, "12.50 lei" in English; the sign is kept. */
export function formatLei(cents: number, locale: "ro" | "en" = "ro"): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const lei = Math.floor(abs / 100).toLocaleString(locale === "ro" ? "ro-RO" : "en-GB");
  const bani = String(abs % 100).padStart(2, "0");
  return `${sign}${lei}${locale === "ro" ? "," : "."}${bani} lei`;
}

export interface Transfer {
  from: string;
  to: string;
  amountCents: number;
}

/**
 * Who should pay whom so every balance in the room reaches 0, with as few payments as the greedy
 * rule gives: the one who owes most pays the one who is owed most, and so on. room_balances()
 * only gives each person's total, so "Ai de dat 10 lei lui Ion" comes from here. Balances that do
 * not add up to 0 (they always do from the database) are settled as far as they can be.
 */
export function settlePlan(balances: { userId: string; balanceCents: number }[]): Transfer[] {
  const owe = balances
    .filter((b) => b.balanceCents < 0)
    .map((b) => ({ id: b.userId, left: -b.balanceCents }))
    .sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));
  const get = balances
    .filter((b) => b.balanceCents > 0)
    .map((b) => ({ id: b.userId, left: b.balanceCents }))
    .sort((a, b) => b.left - a.left || a.id.localeCompare(b.id));

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const amountCents = Math.min(owe[i].left, get[j].left);
    transfers.push({ from: owe[i].id, to: get[j].id, amountCents });
    owe[i].left -= amountCents;
    get[j].left -= amountCents;
    if (owe[i].left === 0) i++;
    if (get[j].left === 0) j++;
  }
  return transfers;
}
