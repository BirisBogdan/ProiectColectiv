import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeInviteCode, redeemErrorMessage } from "@/features/dorm/components/JoinWithCode";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { getMyDorm, leaveDormRoom } from "@/features/dorm/mock/dorm";
import { createInvite, redeemInvite } from "@/features/dorm/mock/invites";
import { resetDemo } from "@/features/dorm/mock/store";
import { REDEEM_ERRORS } from "@/features/dorm/mock/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

describe("normalizeInviteCode", () => {
  it.each([
    ["demo2026", "DEMO2026"],
    ["demo 2026", "DEMO2026"],
    ["  DEMO-2026 ", "DEMO2026"],
    ["de mo\t20 26", "DEMO2026"],
    ["", ""],
  ])("%j → %j", (raw, expected) => expect(normalizeInviteCode(raw)).toBe(expected));
});

describe("redeemErrorMessage", () => {
  it.each([...REDEEM_ERRORS, "failed" as const])(
    "has its own message for %s, in both languages",
    (error) => {
      expect(redeemErrorMessage(error, messages.ro)).toBeTruthy();
      expect(redeemErrorMessage(error, messages.en)).toBeTruthy();
    },
  );

  it("says the messages the TODO asks for", () => {
    expect(redeemErrorMessage("invalid_code", messages.ro)).toMatch(/^Codul nu există/);
    expect(redeemErrorMessage("expired", messages.ro)).toBe("Codul a expirat, cere unul nou.");
    expect(redeemErrorMessage("room_full", messages.ro)).toBe("Camera e plină.");
  });

  it("gives every error a different message", () => {
    const all = [...REDEEM_ERRORS, "failed" as const].map((error) =>
      redeemErrorMessage(error, messages.ro),
    );
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("demo join flow", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 });
    stubBrowserStorage();
    resetDemo();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("joins the demo room with DEMO2026, then refuses a second code", async () => {
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    expect(await getMyDorm()).toBeNull();
    expect(await redeemInvite("DEMO2026")).toEqual({ ok: true, data: { roomId: "room-204" } });
    const dorm = await getMyDorm();
    expect(dorm?.room.number).toBe("204");
    expect(dorm?.roommates).toEqual([{ displayName: "ion.popescu" }]);
    expect(await redeemInvite("DEMO2026")).toEqual({ ok: false, error: "already_member" });
  });

  it.each([
    ["NUEXISTA", "invalid_code"],
    ["EXPIRAT6", "expired"],
    ["REVOCAT6", "revoked"],
    ["FOLOSIT6", "used_up"],
    ["PLINA226", "room_full"],
  ])("refuses %s with %s", async (code, error) => {
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    expect(await redeemInvite(code)).toEqual({ ok: false, error });
  });

  it("creates an invite for the free places and lets the user leave", async () => {
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026");
    const invite = await createInvite();
    expect(invite.ok && invite.data.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(invite.ok && invite.data.maxUses).toBe(2);
    expect(await leaveDormRoom()).toEqual({ ok: true, data: null });
    expect(await getMyDorm()).toBeNull();
  });
});
