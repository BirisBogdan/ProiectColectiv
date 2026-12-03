import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scopeFrom } from "@/app/(app)/dorm/announcements/AnnouncementsScreen";
import {
  validateAnnouncement,
  type AnnouncementFormValues,
} from "@/features/dorm/components/AnnouncementForm";
import { AnnouncementList, timeAgo } from "@/features/dorm/components/AnnouncementList";
import { whatsAppShareUrl, whatsAppText } from "@/features/dorm/components/ShareOnWhatsApp";
import {
  countTodayAnnouncements,
  deleteAnnouncement,
  getDormAnnouncements,
  MAX_ANNOUNCEMENTS_PER_DAY,
  postAnnouncement,
  sortAnnouncements,
} from "@/features/dorm/mock/announcements";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { redeemInvite } from "@/features/dorm/mock/invites";
import { resetDemo } from "@/features/dorm/mock/store";
import type { Announcement, NewAnnouncement } from "@/features/dorm/mock/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

const announcement: Announcement = {
  id: "a-1",
  floor: 2,
  category: "water",
  title: "Oprire apă caldă & rece",
  body: "Joi, 09:00–13:00.\nSe lucrează la țevi.",
  isOfficial: false,
  authorName: "ana.pop",
  createdAt: "2026-12-03T10:00:00.000Z",
  expiresAt: "2026-12-06T10:00:00.000Z",
  canDelete: false,
};

describe("WhatsApp share", () => {
  it("writes the title in bold, the text and the dorm's name", () => {
    expect(whatsAppText(announcement, "Căminul 1, Hașdeu")).toBe(
      "*Oprire apă caldă & rece*\n\nJoi, 09:00–13:00.\nSe lucrează la țevi.\n\n— Căminul 1, Hașdeu",
    );
  });

  it("leaves out an empty text", () => {
    expect(whatsAppText({ title: "Liniște", body: "  " }, "Căminul 1")).toBe(
      "*Liniște*\n\n— Căminul 1",
    );
  });

  it("encodes diacritics, & and new lines so the whole text survives the link", () => {
    const url = whatsAppShareUrl(announcement, "Căminul 1, Hașdeu");
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    const encoded = url.slice("https://wa.me/?text=".length);
    // Nothing that would end or split the parameter is left raw.
    expect(encoded).not.toMatch(/[&#\s?]/);
    expect(encoded).toContain("%26"); // &
    expect(encoded).toContain("%0A"); // new line
    expect(encoded).toContain("%C4%83"); // ă
    expect(new URL(url).searchParams.get("text")).toBe(
      whatsAppText(announcement, "Căminul 1, Hașdeu"),
    );
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it.each([
    [30_000, "chiar acum", "just now"],
    [5 * 60_000, "acum 5 minute", "5 minutes ago"],
    [60 * 60_000, "acum 1 oră", "1 hour ago"],
    [2 * 60 * 60_000 + 59 * 60_000, "acum 2 ore", "2 hours ago"],
    [20 * 60 * 60_000, "acum 20 de ore", "20 hours ago"],
    [3 * 24 * 60 * 60_000, "acum 3 zile", "3 days ago"],
  ])("labels %i ms ago in both languages", (ms, ro, en) => {
    expect(timeAgo(ago(ms), now, "ro", messages.ro)).toBe(ro);
    expect(timeAgo(ago(ms), now, "en", messages.en)).toBe(en);
  });

  it("says just now for a clock that is a little ahead", () => {
    expect(timeAgo(ago(-5_000), now, "ro", messages.ro)).toBe("chiar acum");
  });
});

describe("sortAnnouncements", () => {
  it("puts the official ones first, then the newest", () => {
    const row = (id: string, isOfficial: boolean, createdAt: string) => ({
      id,
      isOfficial,
      createdAt,
    });
    expect(
      sortAnnouncements([
        row("old", false, "2026-12-01T10:00:00Z"),
        row("official-old", true, "2026-11-30T10:00:00Z"),
        row("new", false, "2026-12-03T10:00:00Z"),
        row("official-new", true, "2026-12-02T10:00:00Z"),
      ]).map((item) => item.id),
    ).toEqual(["official-new", "official-old", "new", "old"]);
  });
});

describe("validateAnnouncement", () => {
  const valid: AnnouncementFormValues = {
    category: "noise",
    wholeDorm: false,
    title: "Liniște după 22:00",
    body: "",
    durationDays: 3,
    isOfficial: false,
  };

  it("accepts a complete form, with an empty text", () => {
    expect(validateAnnouncement(valid)).toEqual({});
  });

  it("wants a category", () => {
    expect(validateAnnouncement({ ...valid, category: null })).toEqual({ category: true });
  });

  it("wants a title of 3 to 100 characters, not counting spaces around", () => {
    expect(validateAnnouncement({ ...valid, title: "  ab  " })).toEqual({ titleShort: true });
    expect(validateAnnouncement({ ...valid, title: "abc" })).toEqual({});
    expect(validateAnnouncement({ ...valid, title: "x".repeat(100) })).toEqual({});
    expect(validateAnnouncement({ ...valid, title: "x".repeat(101) })).toEqual({ titleLong: true });
  });

  it("wants at most 1000 characters of text", () => {
    expect(validateAnnouncement({ ...valid, body: "x".repeat(1000) })).toEqual({});
    expect(validateAnnouncement({ ...valid, body: "x".repeat(1001) })).toEqual({ bodyLong: true });
  });
});

describe("scopeFrom", () => {
  it("is the whole dorm unless the URL asks for my floor", () => {
    expect(scopeFrom("floor")).toBe("floor");
    expect(scopeFrom(null)).toBe("dorm");
    expect(scopeFrom("etajul-5")).toBe("dorm");
  });
});

describe("AnnouncementList", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const render = (items: Announcement[]) =>
    renderToStaticMarkup(
      <AnnouncementList
        announcements={items}
        dormName="Căminul demo"
        empty="Niciun anunț acum."
        now={now}
        onRemove={() => {}}
      />,
    );

  it("shows the label, the place, the author, the age and the WhatsApp link", () => {
    const html = render([{ ...announcement, isOfficial: true }]);
    expect(html).toContain("Oficial");
    expect(html).toContain("Apă");
    expect(html).toContain("Etajul 2");
    expect(html).toContain("de ana.pop");
    expect(html).toContain("acum 2 ore");
    expect(html).toContain('href="https://wa.me/?text=');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("offers Delete only to whom may delete", () => {
    expect(render([announcement])).not.toContain("Șterge");
    expect(render([{ ...announcement, canDelete: true }])).toContain("Șterge");
  });

  it("says when there is nothing to show", () => {
    expect(render([])).toContain("Niciun anunț acum.");
  });
});

describe("demo announcements", () => {
  const input: NewAnnouncement = {
    category: "noise",
    wholeDorm: false,
    title: "Liniște după 22:00",
    body: "Avem examen mâine.",
    durationDays: 1,
    isOfficial: false,
  };

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    stubBrowserStorage();
    resetDemo();
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026"); // room 204, floor 2
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the demo ones without the expired one, official first, authors by name only", async () => {
    const list = await getDormAnnouncements(false);
    expect(list?.map((item) => item.id)).toEqual([
      "announcement-seed-1",
      "announcement-seed-2",
      "announcement-seed-3",
    ]);
    expect(list?.[0].isOfficial).toBe(true);
    expect(list?.[0].authorName).toBe("admin.camin");
    expect(JSON.stringify(list)).not.toContain("@");
  });

  it("filters to my floor plus the whole dorm", async () => {
    const list = await getDormAnnouncements(true);
    expect(list?.map((item) => item.floor)).toEqual([null, 2]);
  });

  it("puts a new one on my floor right after the official ones", async () => {
    const posted = await postAnnouncement(input);
    expect(posted).toMatchObject({ ok: true, data: { floor: 2, canDelete: true } });
    const list = await getDormAnnouncements(true);
    expect(list?.map((item) => item.title)).toEqual([
      "Oprire apă caldă joi, 09:00–13:00",
      "Liniște după 22:00",
      "Seară de jocuri în sala de lectură",
    ]);
  });

  it("counts today's new ones for the card", async () => {
    const before = await countTodayAnnouncements();
    await postAnnouncement(input);
    expect(await countTodayAnnouncements()).toBe(before + 1);
  });

  it("hides an announcement once it expires", async () => {
    await postAnnouncement(input); // 1 day
    const later = new Date(Date.now() + 24 * 60 * 60_000 + 1);
    expect(
      (await getDormAnnouncements(true, later))?.some((item) => item.title === input.title),
    ).toBe(false);
  });

  it("rejects bad input as the database would", async () => {
    expect(await postAnnouncement({ ...input, title: "ab" })).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(
      await postAnnouncement({ ...input, durationDays: 30 as NewAnnouncement["durationDays"] }),
    ).toEqual({ ok: false, error: "invalid" });
  });

  it("does not let a student post an official announcement", async () => {
    expect(await postAnnouncement({ ...input, isOfficial: true })).toEqual({
      ok: false,
      error: "not_dorm_admin",
    });
  });

  it("lets the dorm_admin post an official announcement for the whole dorm", async () => {
    await verifyCode("admin@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026");
    const posted = await postAnnouncement({ ...input, isOfficial: true, wholeDorm: true });
    expect(posted).toMatchObject({ ok: true, data: { isOfficial: true, floor: null } });
  });

  it("stops at 3 a day, deleted ones included", async () => {
    for (let index = 0; index < MAX_ANNOUNCEMENTS_PER_DAY; index++) {
      const posted = await postAnnouncement(input);
      expect(posted.ok).toBe(true);
      if (index === 0 && posted.ok) await deleteAnnouncement(posted.data.id);
    }
    expect(await postAnnouncement(input)).toEqual({
      ok: false,
      error: "too_many_announcements",
    });
  });

  it("lets the author and the dorm_admin delete, nobody else", async () => {
    const posted = await postAnnouncement(input);
    if (!posted.ok) throw new Error("not posted");

    // Someone else from the dorm.
    expect(await deleteAnnouncement("announcement-seed-2")).toEqual({
      ok: false,
      error: "not_allowed",
    });

    // The author.
    expect(await deleteAnnouncement(posted.data.id)).toEqual({ ok: true, data: null });
    expect((await getDormAnnouncements(false))?.some((item) => item.id === posted.data.id)).toBe(
      false,
    );
    expect(await deleteAnnouncement(posted.data.id)).toEqual({ ok: false, error: "not_found" });

    // The dorm_admin, on someone else's.
    await verifyCode("admin@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026");
    expect((await getDormAnnouncements(false))?.every((item) => item.canDelete)).toBe(true);
    expect(await deleteAnnouncement("announcement-seed-2")).toEqual({ ok: true, data: null });
  });

  it("shows nothing to someone who is not in the dorm", async () => {
    await verifyCode("strain@stud.ubbcluj.ro", DEMO_OTP);
    expect(await getDormAnnouncements(false)).toBeNull();
    expect(await countTodayAnnouncements()).toBe(0);
    expect(await postAnnouncement(input)).toEqual({ ok: false, error: "not_member" });
  });
});
