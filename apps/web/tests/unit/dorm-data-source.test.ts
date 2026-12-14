import { afterEach, describe, expect, it, vi } from "vitest";
import { dormDataSource } from "@/features/dorm/lib/data-source";
import { mockBackend } from "@/features/dorm/sources/mock";
import { supabaseBackend } from "@/features/dorm/sources/supabase";

// The NEXT_PUBLIC_DORM_DATA_SOURCE switch of features/dorm/backend.ts.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("dormDataSource", () => {
  it("is Supabase when unset or empty, so nobody sees the demo data by accident", () => {
    // Unset: the argument is read from the environment, which the unit tests set to "mock".
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", undefined);
    expect(dormDataSource()).toBe("supabase");
    expect(dormDataSource("")).toBe("supabase");
    expect(dormDataSource("supabase")).toBe("supabase");
  });

  it("is the mocks only when asked for", () => {
    expect(dormDataSource("mock")).toBe("mock");
  });

  it("throws on anything else, instead of quietly showing the demo data", () => {
    expect(() => dormDataSource("demo")).toThrow(/NEXT_PUBLIC_DORM_DATA_SOURCE/);
    expect(() => dormDataSource("Supabase")).toThrow();
  });
});

describe("features/dorm/backend.ts", () => {
  it("uses Supabase by default", async () => {
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", undefined);
    const backend = await import("@/features/dorm/backend");
    expect(backend.DORM_DATA_SOURCE).toBe("supabase");
    expect(backend.IS_DEMO).toBe(false);
    const { supabaseBackend: fresh } = await import("@/features/dorm/sources/supabase");
    expect(backend.getMyDorm).toBe(fresh.getMyDorm);
  });

  it("uses the mocks with NEXT_PUBLIC_DORM_DATA_SOURCE=mock", async () => {
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", "mock");
    const backend = await import("@/features/dorm/backend");
    expect(backend.DORM_DATA_SOURCE).toBe("mock");
    expect(backend.IS_DEMO).toBe(true);
    const { mockBackend: fresh } = await import("@/features/dorm/sources/mock");
    expect(backend.getMyDorm).toBe(fresh.getMyDorm);
  });

  it("uses features/dorm/queries with NEXT_PUBLIC_DORM_DATA_SOURCE=supabase", async () => {
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", "supabase");
    const backend = await import("@/features/dorm/backend");
    expect(backend.DORM_DATA_SOURCE).toBe("supabase");
    expect(backend.IS_DEMO).toBe(false);
    const { supabaseBackend: fresh } = await import("@/features/dorm/sources/supabase");
    expect(backend.getMyDorm).toBe(fresh.getMyDorm);
  });

  it("exports every function of both sources", async () => {
    const backend = await import("@/features/dorm/backend");
    const keys = Object.keys(mockBackend).sort();
    expect(Object.keys(supabaseBackend).sort()).toEqual(keys);
    for (const key of keys) expect(backend).toHaveProperty(key);
  });
});

describe("the Supabase source", () => {
  it("does not know the session before Supabase answers (TODO-51)", () => {
    expect(supabaseBackend.readSession()).toBeUndefined();
    expect(supabaseBackend.getSession()).toBeNull();
  });

  it("refuses another domain before calling Supabase, instead of the demo hint", async () => {
    expect(supabaseBackend.IS_DEMO).toBe(false);
    expect(await supabaseBackend.sendCode("ana@gmail.com")).toEqual({
      ok: false,
      error: "not_student_email",
    });
  });
});
