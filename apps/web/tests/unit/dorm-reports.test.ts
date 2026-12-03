import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowedTransitions, sortReports } from "@/features/dorm/components/ReportList";
import { validateReport, type ReportFormValues } from "@/features/dorm/components/ReportForm";
import { ReportStatusBadge, reportStatusLabel } from "@/features/dorm/components/ReportStatusBadge";
import { fitWithin } from "@/features/dorm/lib/resize-image";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { redeemInvite } from "@/features/dorm/mock/invites";
import {
  createReport,
  getDormReports,
  getMyReports,
  setReportStatus,
} from "@/features/dorm/mock/reports";
import { resetDemo } from "@/features/dorm/mock/store";
import type { MaintenanceReport, ReportStatus } from "@/features/dorm/mock/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

const valid: ReportFormValues = {
  category: "plumbing",
  inMyRoom: true,
  location: "",
  description: "Curge robinetul de la chiuvetă.",
};

describe("validateReport", () => {
  it("accepts a complete form", () => {
    expect(validateReport(valid)).toEqual({});
  });

  it("wants a category", () => {
    expect(validateReport({ ...valid, category: null })).toEqual({ category: true });
  });

  it("wants at least 10 characters of description, not counting spaces around", () => {
    expect(validateReport({ ...valid, description: "Nu merge" })).toEqual({
      descriptionShort: true,
    });
    expect(validateReport({ ...valid, description: "   123456789   " })).toEqual({
      descriptionShort: true,
    });
    expect(validateReport({ ...valid, description: "1234567890" })).toEqual({});
    expect(validateReport({ ...valid, description: "x".repeat(1001) })).toEqual({
      descriptionLong: true,
    });
  });

  it("wants a place for a common space, and only then", () => {
    expect(validateReport({ ...valid, inMyRoom: false })).toEqual({ location: true });
    expect(validateReport({ ...valid, inMyRoom: false, location: "Baia, etajul 2" })).toEqual({});
    expect(validateReport({ ...valid, inMyRoom: false, location: "x".repeat(201) })).toEqual({
      locationLong: true,
    });
    expect(validateReport({ ...valid, inMyRoom: true, location: "x".repeat(201) })).toEqual({});
  });
});

describe("report status", () => {
  it.each([
    ["sent", "Trimis", "Sent"],
    ["in_progress", "În lucru", "In progress"],
    ["resolved", "Rezolvat", "Resolved"],
  ] as [ReportStatus, string, string][])("labels %s in words", (status, ro, en) => {
    expect(reportStatusLabel(status, messages.ro)).toBe(ro);
    expect(reportStatusLabel(status, messages.en)).toBe(en);
    expect(renderToStaticMarkup(ReportStatusBadge({ status, t: messages.ro }))).toContain(ro);
  });

  it.each([
    ["sent", ["in_progress", "resolved"]],
    ["in_progress", ["resolved"]],
    ["resolved", []],
  ] as [ReportStatus, ReportStatus[]][])(
    "offers the allowed transitions from %s",
    (status, next) => {
      expect(allowedTransitions(status)).toEqual(next);
    },
  );

  it("sorts the newest report first", () => {
    const report = (id: string, createdAt: string) => ({ id, createdAt }) as MaintenanceReport;
    expect(
      sortReports([report("a", "2026-11-01T10:00:00Z"), report("b", "2026-11-03T10:00:00Z")]).map(
        (r) => r.id,
      ),
    ).toEqual(["b", "a"]);
  });
});

describe("fitWithin", () => {
  it("shrinks the longest side to 1600 px and keeps the ratio", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
  });

  it("never upscales a small photo", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("demo reports", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    stubBrowserStorage();
    resetDemo();
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends a report with a photo, and the admin's change reaches the author", async () => {
    const created = await createReport(
      {
        category: "heating",
        description: "Caloriferul e rece de ieri.",
        inMyRoom: true,
        location: null,
      },
      new Blob(["jpeg"], { type: "image/jpeg" }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.photoError).toBeNull();
    expect(created.data.report).toMatchObject({ status: "sent", roomNumber: "204" });
    expect(created.data.report.photoPath).toMatch(/\.jpg$/);
    expect(created.data.report).not.toHaveProperty("email");
    expect(await getDormReports()).toBeNull();

    await verifyCode("admin@stud.ubbcluj.ro", DEMO_OTP);
    expect((await getDormReports())?.length).toBe(3);
    expect(await setReportStatus(created.data.report.id, "resolved")).toEqual({
      ok: true,
      data: null,
    });
    expect(await setReportStatus(created.data.report.id, "sent")).toEqual({
      ok: false,
      error: "invalid_transition",
    });

    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    expect((await getMyReports())[0].status).toBe("resolved");
  });

  it("keeps the report when the photo cannot be attached", async () => {
    const tooBig = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]);
    const created = await createReport(
      {
        category: "other",
        description: "Ușa de la intrare nu se închide.",
        inMyRoom: false,
        location: "Intrarea",
      },
      tooBig,
    );
    expect(created.ok && created.data.photoError).toBe("too_large");
    expect(await getMyReports()).toHaveLength(1);
  });

  it("stops at 5 reports a day", async () => {
    const input = {
      category: "other" as const,
      description: "Încă o problemă de test.",
      inMyRoom: true,
      location: null,
    };
    for (let index = 0; index < 5; index++) expect((await createReport(input, null)).ok).toBe(true);
    expect(await createReport(input, null)).toEqual({ ok: false, error: "too_many_reports" });
  });
});
