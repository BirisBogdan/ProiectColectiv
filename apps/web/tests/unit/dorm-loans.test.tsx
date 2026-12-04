import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  boardAction,
  LoanBoard,
  myLoanAction,
  myLoanStatus,
} from "@/features/dorm/components/LoanBoard";
import { validateLoanRequest } from "@/features/dorm/components/LoanRequestForm";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { redeemInvite } from "@/features/dorm/mock/invites";
import {
  askToBorrow,
  cancelLoanRequest,
  getLoanBoard,
  getMyLoans,
  LOAN_LIFETIME_MS,
  markReturned,
  MAX_OPEN_REQUESTS,
  offerToLend,
} from "@/features/dorm/mock/loans";
import { readState, resetDemo, writeState } from "@/features/dorm/mock/store";
import type { LoanBoardEntry, MyLoan } from "@/features/dorm/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

const ro = messages.ro.dorm.loans;
const en = messages.en.dorm.loans;

function loan(overrides: Partial<MyLoan>): MyLoan {
  return {
    id: "l-1",
    item: "Fier de călcat",
    note: null,
    status: "open",
    role: "borrower",
    otherName: null,
    otherRoomNumber: null,
    neededUntil: null,
    createdAt: "2026-12-04T10:00:00Z",
    acceptedAt: null,
    returnedAt: null,
    ...overrides,
  };
}

describe("each status, from each side", () => {
  it.each([
    [{ role: "borrower", status: "open" }, "Așteaptă un vecin", "cancel"],
    [
      { role: "borrower", status: "accepted", otherName: "ion", otherRoomNumber: "214" },
      "ion, camera 214 ți-l împrumută",
      null,
    ],
    [{ role: "borrower", status: "returned", otherName: "ion" }, "Returnat", null],
    [
      { role: "lender", status: "accepted", otherName: "ana", otherRoomNumber: "101" },
      "L-ai împrumutat lui ana, camera 101",
      "returned",
    ],
    [{ role: "lender", status: "returned", otherName: "ana" }, "Ți l-a dat înapoi", null],
  ] as const)("%o → „%s”, button %s", (fields, label, action) => {
    const item = loan(fields);
    expect(myLoanStatus(item, ro)).toBe(label);
    expect(myLoanAction(item)).toBe(action);
  });

  it("has the labels in English too", () => {
    expect(
      myLoanStatus(
        loan({ role: "lender", status: "accepted", otherName: "ana", otherRoomNumber: "101" }),
        en,
      ),
    ).toBe("You lent it to ana, room 101");
  });

  it("leaves out the room when the other person no longer has one", () => {
    expect(myLoanStatus(loan({ role: "borrower", status: "accepted", otherName: "ion" }), ro)).toBe(
      "ion ți-l împrumută",
    );
  });
});

describe("the board", () => {
  const entry: LoanBoardEntry = {
    id: "b-1",
    item: "Uscător de rufe",
    note: "Doar azi",
    neededUntil: null,
    floor: 2,
    requesterName: "andrei.toma",
    createdAt: "2026-12-04T08:00:00Z",
    expiresAt: "2026-12-07T08:00:00Z",
    isMine: false,
  };

  it("offers on someone else's request and cancels on mine", () => {
    expect(boardAction(entry)).toBe("offer");
    expect(boardAction({ ...entry, isMine: true })).toBe("cancel");
  });

  it("shows the requester, the floor and the buttons for each side", () => {
    const html = renderToStaticMarkup(
      <LoanBoard
        board={[entry, { ...entry, id: "b-2", isMine: true }]}
        myLoans={[
          loan({ role: "lender", status: "accepted", otherName: "ana", otherRoomNumber: "101" }),
        ]}
        busyId={null}
        onOffer={() => {}}
        onCancel={() => {}}
        onReturned={() => {}}
      />,
    );
    expect(html).toContain("de la andrei.toma · Etajul 2");
    expect(html).toContain("Cererea ta");
    expect(html).toContain(">Îl am eu</button>");
    expect(html).toContain(">Anulează cererea</button>");
    expect(html).toContain(">Mi l-a dat înapoi</button>");
    expect(html).toContain("Nu ai nicio cerere acum.");
  });
});

describe("validateLoanRequest", () => {
  it("turns the form into the ask_to_borrow input, until the end of the day in Bucharest", () => {
    expect(
      validateLoanRequest(
        { item: " Tigaie ", note: "  ", neededUntil: "2026-12-05" },
        "2026-12-04",
      ),
    ).toEqual({
      ok: true,
      request: { item: "Tigaie", note: null, neededUntil: "2026-12-05T21:59:00.000Z" },
    });
  });

  it("reports every wrong field", () => {
    expect(
      validateLoanRequest(
        { item: "x", note: "a".repeat(301), neededUntil: "2026-12-03" },
        "2026-12-04",
      ),
    ).toEqual({ ok: false, errors: ["item", "note", "neededUntil"] });
  });
});

describe("the loans mock, with two neighbours", () => {
  const NOW = new Date("2026-12-04T10:00:00Z");
  const A = "ana.test@stud.ubbcluj.ro"; // asks
  const B = "dan.test@stud.ubbcluj.ro"; // lends

  async function signIn(email: string) {
    await verifyCode(email, DEMO_OTP);
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    stubBrowserStorage();
    resetDemo();
    await signIn(A);
    await redeemInvite("DEMO2026"); // room 204, floor 2
    await signIn(B);
    await redeemInvite("DEMO2026");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the demo requests without the expired one, my floor first", async () => {
    const board = await getLoanBoard(NOW);
    expect(board?.map((entry) => entry.item)).toEqual(["Uscător de rufe", "Fier de călcat"]);
  });

  it("ask, offer, return: each step shows up for the other person", async () => {
    await signIn(A);
    const asked = await askToBorrow({ item: "Fier de călcat", note: null, neededUntil: null }, NOW);
    if (!asked.ok) throw new Error("not asked");
    expect((await getMyLoans(NOW)).map((row) => [row.item, row.status, row.role])).toEqual([
      ["Fier de călcat", "open", "borrower"],
    ]);

    await signIn(B);
    const seen = (await getLoanBoard(NOW))?.find((entry) => entry.id === asked.data.id);
    expect(seen).toMatchObject({ requesterName: "ana.test", isMine: false, floor: 2 });
    expect(await offerToLend(asked.data.id, NOW)).toEqual({ ok: true, data: null });
    expect((await getLoanBoard(NOW))?.some((entry) => entry.id === asked.data.id)).toBe(false);
    expect((await getMyLoans(NOW))[0]).toMatchObject({
      role: "lender",
      status: "accepted",
      otherName: "ana.test",
      otherRoomNumber: "204",
    });

    await signIn(A);
    expect((await getMyLoans(NOW))[0]).toMatchObject({
      role: "borrower",
      status: "accepted",
      otherName: "dan.test",
      otherRoomNumber: "204",
    });
    // Only the lender confirms it came back.
    expect(await markReturned(asked.data.id, NOW)).toEqual({ ok: false, error: "not_allowed" });

    await signIn(B);
    expect(await markReturned(asked.data.id, NOW)).toEqual({ ok: true, data: null });
    expect((await getMyLoans(NOW))[0].status).toBe("returned");
    expect(await markReturned(asked.data.id, NOW)).toEqual({ ok: false, error: "not_accepted" });
  });

  it("refuses your own request, and a request someone else already took", async () => {
    await signIn(A);
    const asked = await askToBorrow({ item: "Tigaie", note: null, neededUntil: null }, NOW);
    if (!asked.ok) throw new Error("not asked");
    expect(await offerToLend(asked.data.id, NOW)).toEqual({ ok: false, error: "own_request" });

    await signIn(B);
    await offerToLend(asked.data.id, NOW);
    await signIn("ion.test@stud.ubbcluj.ro");
    await redeemInvite("DEMO2026");
    expect(await offerToLend(asked.data.id, NOW)).toEqual({ ok: false, error: "already_taken" });
  });

  it("expires a request after 3 days", async () => {
    await signIn(A);
    const asked = await askToBorrow({ item: "Tigaie", note: null, neededUntil: null }, NOW);
    if (!asked.ok) throw new Error("not asked");
    const later = new Date(NOW.getTime() + LOAN_LIFETIME_MS);
    await signIn(B);
    expect((await getLoanBoard(later))?.some((entry) => entry.id === asked.data.id)).toBe(false);
    expect(await offerToLend(asked.data.id, later)).toEqual({ ok: false, error: "expired" });
  });

  it("allows 3 open requests per person, and cancelling frees one", async () => {
    await signIn(A);
    const ids: string[] = [];
    for (let index = 0; index < MAX_OPEN_REQUESTS; index++) {
      const asked = await askToBorrow(
        { item: `Obiect ${index}`, note: null, neededUntil: null },
        NOW,
      );
      if (asked.ok) ids.push(asked.data.id);
    }
    expect(await askToBorrow({ item: "Încă unul", note: null, neededUntil: null }, NOW)).toEqual({
      ok: false,
      error: "too_many_requests",
    });
    expect(await cancelLoanRequest(ids[0], NOW)).toEqual({ ok: true, data: null });
    expect(await cancelLoanRequest(ids[0], NOW)).toEqual({ ok: false, error: "not_open" });
    expect((await askToBorrow({ item: "Încă unul", note: null, neededUntil: null }, NOW)).ok).toBe(
      true,
    );
  });

  it("lets only the requester cancel", async () => {
    await signIn(A);
    const asked = await askToBorrow({ item: "Tigaie", note: null, neededUntil: null }, NOW);
    if (!asked.ok) throw new Error("not asked");
    await signIn(B);
    expect(await cancelLoanRequest(asked.data.id, NOW)).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("refuses a date that has passed", async () => {
    await signIn(A);
    expect(
      await askToBorrow({ item: "Tigaie", note: null, neededUntil: "2026-12-04T09:00:00Z" }, NOW),
    ).toEqual({ ok: false, error: "invalid" });
  });

  it("is null for someone not in the dorm", async () => {
    await signIn("strain@stud.ubbcluj.ro");
    expect(await getLoanBoard(NOW)).toBeNull();
  });

  it("keeps the demo requests once something is written", async () => {
    await signIn(A);
    await askToBorrow({ item: "Tigaie", note: null, neededUntil: null }, NOW);
    expect(readState().loans?.length).toBe(4);
    writeState({ ...readState(), loans: undefined });
    expect((await getLoanBoard(NOW))?.length).toBe(2);
  });
});
