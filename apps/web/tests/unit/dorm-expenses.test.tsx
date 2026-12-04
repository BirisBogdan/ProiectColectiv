import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BalanceSummary, myBalance } from "@/features/dorm/components/BalanceSummary";
import { validateExpense } from "@/features/dorm/components/ExpenseForm";
import { formatLei, parseLei, settlePlan } from "@/features/dorm/lib/money";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import {
  addExpense,
  DELETE_WINDOW_MS,
  deleteExpense,
  getRoomBalances,
  getRoomExpenses,
  recordSettlement,
  splitEqually,
} from "@/features/dorm/mock/expenses";
import { redeemInvite } from "@/features/dorm/mock/invites";
import { resetDemo } from "@/features/dorm/mock/store";
import type { RoomBalance } from "@/features/dorm/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

describe("parseLei", () => {
  it.each([
    ["12,50", 1250],
    ["12.50", 1250],
    ["12.5", 1250],
    ["12,5", 1250],
    ["12", 1200],
    [" 7,05 ", 705],
    ["0,01", 1],
    ["100000", 10_000_000],
  ])("%s → %i bani", (input, cents) => {
    expect(parseLei(input)).toBe(cents);
  });

  it.each(["abc", "0", "0,00", "-3", "", "12,555", "1.234,50", "12 lei", "100000,01", "1e3"])(
    "rejects %s",
    (input) => {
      expect(parseLei(input)).toBeNull();
    },
  );
});

describe("formatLei", () => {
  it.each([
    [1250, "ro", "12,50 lei"],
    [1250, "en", "12.50 lei"],
    [5, "ro", "0,05 lei"],
    [-1000, "ro", "-10,00 lei"],
    [0, "ro", "0,00 lei"],
  ] as const)("%i in %s → %s", (cents, locale, text) => {
    expect(formatLei(cents, locale)).toBe(text);
  });

  it("separates thousands", () => {
    expect(formatLei(123_456_78, "ro")).toBe("123.456,78 lei");
    expect(formatLei(123_456_78, "en")).toBe("123,456.78 lei");
  });
});

describe("splitEqually", () => {
  it("10 lei among 3 is 334 + 333 + 333, the extra ban to the payer", () => {
    expect(splitEqually(1000, "b", ["a", "b", "c"])).toEqual([
      { userId: "a", shareCents: 333 },
      { userId: "b", shareCents: 334 },
      { userId: "c", shareCents: 333 },
    ]);
  });

  it("gives the extra bani to the first people when the payer does not share", () => {
    expect(splitEqually(1001, "z", ["c", "a", "b"])).toEqual([
      { userId: "a", shareCents: 334 },
      { userId: "b", shareCents: 334 },
      { userId: "c", shareCents: 333 },
    ]);
  });
});

describe("settlePlan", () => {
  it("pays the person who is owed, and adds up to every balance", () => {
    expect(
      settlePlan([
        { userId: "ana", balanceCents: 2000 },
        { userId: "dan", balanceCents: -1000 },
        { userId: "ion", balanceCents: -1000 },
      ]),
    ).toEqual([
      { from: "dan", to: "ana", amountCents: 1000 },
      { from: "ion", to: "ana", amountCents: 1000 },
    ]);
  });

  it("splits one debt between two people who are owed", () => {
    expect(
      settlePlan([
        { userId: "ana", balanceCents: 700 },
        { userId: "dan", balanceCents: 300 },
        { userId: "ion", balanceCents: -1000 },
      ]),
    ).toEqual([
      { from: "ion", to: "ana", amountCents: 700 },
      { from: "ion", to: "dan", amountCents: 300 },
    ]);
  });

  it("is empty when everyone is square", () => {
    expect(settlePlan([{ userId: "ana", balanceCents: 0 }])).toEqual([]);
  });
});

function balance(
  userId: string,
  balanceCents: number,
  extra: Partial<RoomBalance> = {},
): RoomBalance {
  return { userId, displayName: userId, balanceCents, isMe: false, isActive: true, ...extra };
}

describe("the balance text", () => {
  it("says what I get back and from whom", () => {
    const balances = [
      balance("ana", 2000, { isMe: true }),
      balance("dan", -1000),
      balance("ion", -1000),
    ];
    expect(myBalance(balances)).toEqual({
      kind: "receive",
      amountCents: 2000,
      from: ["dan", "ion"],
    });
    const html = renderToStaticMarkup(
      <BalanceSummary balances={balances} onSettle={async () => true} />,
    );
    expect(html).toContain("Ai de primit 20,00 lei");
    expect(html).toContain("de la dan, ion");
  });

  it("says whom I owe, with the button to record the payment", () => {
    const balances = [
      balance("ana", 2000),
      balance("dan", -1000, { isMe: true }),
      balance("ion", -1000),
    ];
    expect(myBalance(balances)).toEqual({
      kind: "give",
      transfers: [{ toUserId: "ana", toName: "ana", amountCents: 1000 }],
    });
    const html = renderToStaticMarkup(
      <BalanceSummary balances={balances} onSettle={async () => true} />,
    );
    expect(html).toContain("Ai de dat 10,00 lei lui ana");
    expect(html).toContain("I-am dat banii");
  });

  it("says I am square", () => {
    const balances = [balance("ana", 0, { isMe: true }), balance("dan", 0)];
    expect(myBalance(balances)).toEqual({ kind: "settled" });
    expect(
      renderToStaticMarkup(<BalanceSummary balances={balances} onSettle={async () => true} />),
    ).toContain("Ești la zi.");
  });

  it("has the same texts in English", () => {
    const t = messages.en.dorm.expenses;
    expect(t.toReceive("20.00 lei")).toBe("You get back 20.00 lei");
    expect(t.toGive("10.00 lei", "Ion")).toBe("You owe Ion 10.00 lei");
    expect(t.cardBalance(0, "0.00 lei")).toBe("You are all square.");
  });
});

describe("validateExpense", () => {
  const values = {
    amount: "30",
    description: "Detergent",
    spentOn: "2026-12-04",
    paidBy: "me",
    splitBetween: ["me", "ana"],
  };

  it("turns the form into the add_expense input", () => {
    expect(validateExpense(values, "2026-12-04")).toEqual({
      ok: true,
      expense: {
        amountCents: 3000,
        description: "Detergent",
        spentOn: "2026-12-04",
        paidBy: "me",
        splitBetween: ["me", "ana"],
      },
    });
  });

  it("reports every wrong field", () => {
    expect(
      validateExpense(
        { ...values, amount: "abc", description: " x ", spentOn: "2026-12-05", splitBetween: [] },
        "2026-12-04",
      ),
    ).toEqual({ ok: false, errors: ["amount", "description", "date", "split"] });
  });
});

describe("the expenses mock, with 3 roommates", () => {
  const NOW = new Date("2026-12-04T10:00:00Z");
  const A = "ana.test@stud.ubbcluj.ro";
  const B = "dan.test@stud.ubbcluj.ro";
  const C = "ion.test@stud.ubbcluj.ro";

  async function signIn(email: string) {
    await verifyCode(email, DEMO_OTP);
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    stubBrowserStorage();
    resetDemo();
    for (const email of [A, B, C]) {
      await signIn(email);
      await redeemInvite("DEMO2026"); // room 204, which also has ion.popescu
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function myBalanceCents(email: string): Promise<number | undefined> {
    await signIn(email);
    return (await getRoomBalances())?.find((row) => row.isMe)?.balanceCents;
  }

  it("30 lei paid by one shows +20 for them and -10 for the other two, for everyone", async () => {
    await signIn(A);
    const added = await addExpense(
      {
        amountCents: 3000,
        description: "Detergent",
        spentOn: "2026-12-04",
        paidBy: A,
        splitBetween: [A, B, C],
      },
      NOW,
    );
    expect(added.ok).toBe(true);

    expect(await myBalanceCents(A)).toBe(2000);
    expect(await myBalanceCents(B)).toBe(-1000);
    expect(await myBalanceCents(C)).toBe(-1000);

    // ion.popescu lives there too, with nothing recorded.
    const all = await getRoomBalances();
    expect(all?.map((row) => row.balanceCents).reduce((sum, cents) => sum + cents, 0)).toBe(0);
    expect(all?.find((row) => row.displayName === "ion.popescu")?.balanceCents).toBe(0);

    await signIn(C);
    expect((await getRoomExpenses(NOW))?.map((row) => row.description)).toEqual(["Detergent"]);
  });

  it("“I gave them the money” brings the balances to 0", async () => {
    await signIn(A);
    await addExpense(
      {
        amountCents: 3000,
        description: "Detergent",
        spentOn: "2026-12-04",
        paidBy: A,
        splitBetween: [A, B, C],
      },
      NOW,
    );
    await signIn(B);
    expect((await recordSettlement(A, 1000, NOW)).ok).toBe(true);
    await signIn(C);
    expect((await recordSettlement(A, 1000, NOW)).ok).toBe(true);

    expect(await myBalanceCents(A)).toBe(0);
    expect(await myBalanceCents(B)).toBe(0);
    expect(await myBalanceCents(C)).toBe(0);
  });

  it("refuses a settlement to yourself or to a stranger", async () => {
    await signIn(A);
    expect(await recordSettlement(A, 100, NOW)).toEqual({ ok: false, error: "invalid" });
    expect(await recordSettlement("nimeni@stud.ubbcluj.ro", 100, NOW)).toEqual({
      ok: false,
      error: "invalid",
    });
  });

  it("refuses an expense split with someone from another room, or in the future", async () => {
    await signIn(A);
    const base = { amountCents: 100, description: "Pâine", paidBy: A };
    expect(
      await addExpense(
        { ...base, spentOn: "2026-12-04", splitBetween: [A, "ana.pop@stud.ubbcluj.ro"] },
        NOW,
      ),
    ).toEqual({ ok: false, error: "invalid" });
    expect(await addExpense({ ...base, spentOn: "2026-12-05", splitBetween: [A] }, NOW)).toEqual({
      ok: false,
      error: "invalid",
    });
  });

  it("lets only whoever added it delete it, within 48 hours", async () => {
    await signIn(A);
    const added = await addExpense(
      {
        amountCents: 900,
        description: "Hârtie",
        spentOn: "2026-12-04",
        paidBy: A,
        splitBetween: [A, B, C],
      },
      NOW,
    );
    if (!added.ok) throw new Error("not added");

    await signIn(B);
    expect((await getRoomExpenses(NOW))?.[0].canDelete).toBe(false);
    expect(await deleteExpense(added.data.id, NOW)).toEqual({ ok: false, error: "not_allowed" });

    await signIn(A);
    const late = new Date(NOW.getTime() + DELETE_WINDOW_MS);
    expect(await deleteExpense(added.data.id, late)).toEqual({ ok: false, error: "too_late" });
    expect((await getRoomExpenses(NOW))?.[0].canDelete).toBe(true);
    expect(await deleteExpense(added.data.id, NOW)).toEqual({ ok: true, data: null });
    expect(await getRoomExpenses(NOW)).toEqual([]);
    expect(await myBalanceCents(B)).toBe(0);
  });

  it("is null for someone not in a room", async () => {
    await signIn("strain@stud.ubbcluj.ro");
    expect(await getRoomBalances()).toBeNull();
    expect(await getRoomExpenses(NOW)).toBeNull();
  });
});
