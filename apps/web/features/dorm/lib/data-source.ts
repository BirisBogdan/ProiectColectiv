// Where the dorm pages get their data from: NEXT_PUBLIC_DORM_DATA_SOURCE, like ROOMS_DATA_SOURCE
// for /rooms. It is NEXT_PUBLIC_ because the dorm pages are client components: Next.js inlines
// only NEXT_PUBLIC_ variables into the browser bundle, at build time.
//
//   unset or "supabase"  the typed functions in ../queries, against the Supabase of .env.local
//   "mock"                the demo mocks in ../mock (state in localStorage, sign-in code 123456);
//                         only when asked for, by the tests (vitest.config.ts, playwright.config.ts)
//
// Since TODO-63 nobody sees the demo data by accident: unset means the real backend.
// Any other value throws: a typo must not silently show the demo data.

export const DORM_DATA_SOURCES = ["mock", "supabase"] as const;
export type DormDataSource = (typeof DORM_DATA_SOURCES)[number];

export function dormDataSource(
  value: string | undefined = process.env.NEXT_PUBLIC_DORM_DATA_SOURCE,
): DormDataSource {
  if (value === undefined || value === "") return "supabase";
  if ((DORM_DATA_SOURCES as readonly string[]).includes(value)) return value as DormDataSource;
  throw new Error(
    `NEXT_PUBLIC_DORM_DATA_SOURCE must be "mock" or "supabase" (or unset), not "${value}".`,
  );
}
