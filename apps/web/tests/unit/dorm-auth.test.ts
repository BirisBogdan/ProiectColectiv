import { describe, expect, it } from "vitest";
import { isStudentEmail, loginPath, normalizeOtp, safeNextPath } from "@/features/dorm/lib/auth";

describe("isStudentEmail", () => {
  it.each(["ion.popescu@stud.ubbcluj.ro", "ION@STUD.UBBCLUJ.RO", "  ana.pop@Stud.UbbCluj.ro  "])(
    "accepts %s",
    (email) => expect(isStudentEmail(email)).toBe(true),
  );

  it.each([
    "x@gmail.com",
    "x@ubbcluj.ro",
    "x@stud.ubbcluj.ro.evil.com",
    "x@evilstud.ubbcluj.ro",
    "x@evil.stud.ubbcluj.ro",
    "@stud.ubbcluj.ro",
    "a@b@stud.ubbcluj.ro",
    "ion popescu@stud.ubbcluj.ro",
    "stud.ubbcluj.ro",
    "",
  ])("refuses %j", (email) => expect(isStudentEmail(email)).toBe(false));
});

describe("safeNextPath", () => {
  it.each([
    ["/dorm/laundry", "/dorm/laundry"],
    ["/dorm/laundry?day=2026-11-25", "/dorm/laundry?day=2026-11-25"],
    ["/rooms#top", "/rooms#top"],
  ])("keeps the internal path %s", (next, expected) => expect(safeNextPath(next)).toBe(expected));

  it.each([
    null,
    undefined,
    "",
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "javascript:alert(1)",
    "dorm",
    "/\t/evil.com",
  ])("ignores the external or broken next %j", (next) => expect(safeNextPath(next)).toBe("/dorm"));

  it("builds the login link with an encoded next", () => {
    expect(loginPath("/dorm/laundry?day=2026-11-25")).toBe(
      "/login?next=%2Fdorm%2Flaundry%3Fday%3D2026-11-25",
    );
    expect(loginPath("https://evil.com")).toBe("/login?next=%2Fdorm");
  });
});

describe("normalizeOtp", () => {
  it("keeps up to six digits", () => {
    expect(normalizeOtp(" 123 456 ")).toBe("123456");
    expect(normalizeOtp("12-34-56-78")).toBe("123456");
    expect(normalizeOtp("abc")).toBe("");
  });
});
