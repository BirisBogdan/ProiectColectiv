import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConsentForm } from "@/features/core/components/ConsentForm";
import { PolicyText } from "@/features/core/components/PolicyText";
import {
  afterConsentPath,
  consentPath,
  matchesConfirmWord,
  pageGate,
} from "@/features/core/lib/consent";
import { inlineParts, parsePolicy } from "@/features/core/lib/policy";
import { DELETED_USER, deleteMyAccount } from "@/features/core/mock/account";
import {
  acceptConsent,
  DEMO_POLICY_VERSION,
  getConsentStatus,
} from "@/features/core/mock/consents";
import { DEMO_OTP, signOut, verifyCode } from "@/features/dorm/mock/auth";
import { balancesFor } from "@/features/dorm/mock/expenses";
import { readState, resetDemo, writeState } from "@/features/dorm/mock/store";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

// TODO-65: the redirect to /consent, the consent and account pages' logic, and the demo data
// behind them. The rules in the database are covered by consents.test.sql and
// delete_account.test.sql; the queries by core-consents.test.ts and core-account.test.ts.

const ANA = "ana.test@stud.ubbcluj.ro";
const ION = "ion.test@stud.ubbcluj.ro";

describe("pageGate", () => {
  const page = "/dorm/laundry?day=2026-12-14";

  it("waits while the session or the consent is not known yet", () => {
    expect(pageGate(undefined, "loading", page)).toEqual({ show: false, redirectTo: null });
    expect(pageGate(true, "loading", page)).toEqual({ show: false, redirectTo: null });
  });

  it("sends a signed-out user to /login, whatever the consent", () => {
    for (const consent of ["loading", "missing", "accepted", "unknown"] as const) {
      expect(pageGate(false, consent, page)).toEqual({
        show: false,
        redirectTo: `/login?next=${encodeURIComponent(page)}`,
      });
    }
  });

  it("sends a new account to /consent, keeping the page it wanted", () => {
    expect(pageGate(true, "missing", page)).toEqual({
      show: false,
      redirectTo: `/consent?next=${encodeURIComponent(page)}`,
    });
  });

  it("shows the page after the consent, and when the status cannot be read", () => {
    expect(pageGate(true, "accepted", page)).toEqual({ show: true });
    expect(pageGate(true, "unknown", page)).toEqual({ show: true });
  });
});

describe("the next path", () => {
  it.each([
    ["/dorm/loans", "/dorm/loans"],
    [null, "/dorm"],
    ["https://evil.com", "/dorm"],
    ["//evil.com", "/dorm"],
    ["/consent", "/dorm"],
    ["/consent?next=/consent", "/dorm"],
  ])("after accepting, %s leads to %s", (next, expected) => {
    expect(afterConsentPath(next)).toBe(expected);
  });

  it("never puts another site in the consent link", () => {
    expect(consentPath("//evil.com")).toBe("/consent?next=%2Fdorm");
  });
});

describe("matchesConfirmWord", () => {
  it.each(["STERGE", "sterge", " Șterge ", "ŞTERGE"])("accepts %j", (typed) => {
    expect(matchesConfirmWord(typed, "STERGE")).toBe(true);
  });
  it.each(["", "STERG", "STERGE TOT", "DELETE"])("refuses %j", (typed) => {
    expect(matchesConfirmWord(typed, "STERGE")).toBe(false);
  });
});

describe("ConsentForm", () => {
  it("starts with the box not ticked and the button disabled", () => {
    const html = renderToStaticMarkup(
      <ConsentForm
        version="2026-12"
        onAccepted={() => {}}
        onVersionChanged={() => {}}
        onSignedOut={() => {}}
      />,
    );
    const checkbox = /<input[^>]*type="checkbox"[^>]*>/.exec(html)?.[0];
    expect(checkbox).toBeDefined();
    expect(checkbox).not.toMatch(/checked/);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    expect(html).toContain('href="/privacy"');
    expect(html).toContain(messages.ro.core.consent.version("2026-12"));
  });
});

describe("the privacy policy page", () => {
  const markdown = readFileSync(
    path.join(__dirname, "..", "..", "..", "..", "docs", "privacy-policy.md"),
    "utf8",
  );
  const policy = parsePolicy(markdown);
  const html = renderToStaticMarkup(<PolicyText policy={policy} />);

  it("shows the same version as the demo data", () => {
    expect(policy.version).toBe(DEMO_POLICY_VERSION);
  });

  it("shows every section and every table row of docs/privacy-policy.md", () => {
    const headings = markdown.split("\n").filter((line) => line.startsWith("## "));
    expect(policy.blocks.filter((block) => block.type === "heading")).toHaveLength(headings.length);
    const tableLines = markdown.split("\n").filter((line) => line.startsWith("|"));
    const rows = policy.blocks.flatMap((block) => (block.type === "table" ? block.rows : []));
    expect(rows).toHaveLength(tableLines.length - 2);
    for (const row of rows) expect(row).toHaveLength(3);
  });

  it("leaves no Markdown and no team notes in the page", () => {
    expect(html).not.toMatch(/\*\*|`|\|/);
    expect(html).not.toContain("Înainte de pilot");
    expect(html).not.toContain("current_policy_version");
  });

  it("splits bold and code inside a line", () => {
    expect(inlineParts("a **b** `c`")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " " },
      { kind: "code", text: "c" },
    ]);
  });

  it("fails loudly when the version is missing", () => {
    expect(() => parsePolicy("# Politica\n\nText")).toThrow(/version/);
  });
});

describe("the demo consent and account", () => {
  beforeEach(() => {
    stubBrowserStorage();
    resetDemo();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks a new account once, and remembers it per account", async () => {
    expect(await getConsentStatus()).toBeNull();
    await verifyCode(ANA, DEMO_OTP);
    expect((await getConsentStatus())?.accepted).toBe(false);

    const now = new Date("2026-12-13T10:00:00Z");
    expect(await acceptConsent(DEMO_POLICY_VERSION, now)).toEqual({
      ok: true,
      data: { acceptedAt: now.toISOString() },
    });
    // Accepting again keeps the first time, like accept_consent().
    await acceptConsent(DEMO_POLICY_VERSION, new Date("2026-12-14T10:00:00Z"));
    expect((await getConsentStatus())?.acceptedAt).toBe(now.toISOString());

    await verifyCode(ION, DEMO_OTP);
    expect((await getConsentStatus())?.accepted).toBe(false);
  });

  it("refuses another version, and someone signed out", async () => {
    expect(await acceptConsent(DEMO_POLICY_VERSION)).toEqual({ ok: false, error: "not_signed_in" });
    await verifyCode(ANA, DEMO_OTP);
    expect(await acceptConsent("2020-01")).toEqual({ ok: false, error: "invalid_version" });
  });

  it("deletes the account, keeping the roommates' balances", async () => {
    await verifyCode(ANA, DEMO_OTP);
    await acceptConsent(DEMO_POLICY_VERSION);
    const state = readState();
    writeState({
      ...state,
      members: { [ANA]: "room-104", [ION]: "room-104" },
      expenses: [
        {
          id: "e-1",
          roomId: "room-104",
          paidBy: ANA,
          amountCents: 3000,
          description: "Detergent",
          spentOn: "2026-12-10",
          createdBy: ANA,
          createdAt: "2026-12-10T10:00:00Z",
          deletedAt: null,
          shares: [
            { userId: ANA, shareCents: 1500 },
            { userId: ION, shareCents: 1500 },
          ],
        },
      ],
    });

    expect(await deleteMyAccount()).toEqual({ ok: true, data: null });
    expect(await getConsentStatus()).toBeNull(); // signed out
    const after = readState();
    expect(JSON.stringify(after)).not.toContain(ANA);
    expect(after.members).toEqual({ [ION]: "room-104" });
    expect(
      balancesFor(after, "room-104", ION).map((row) => [row.userId, row.balanceCents]),
    ).toEqual([
      [ION, -1500],
      [DELETED_USER, 1500],
    ]);

    // The same address starts again as a new account.
    await verifyCode(ANA, DEMO_OTP);
    expect((await getConsentStatus())?.accepted).toBe(false);
    await signOut();
    expect(await deleteMyAccount()).toEqual({ ok: false, error: "not_signed_in" });
  });
});
