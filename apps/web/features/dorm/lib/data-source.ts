// Where the dorm pages get their data from: NEXT_PUBLIC_DORM_DATA_SOURCE, like ROOMS_DATA_SOURCE
// for /rooms. It is NEXT_PUBLIC_ because the dorm pages are client components: Next.js inlines
// only NEXT_PUBLIC_ variables into the browser bundle, at build time.
//
//   unset or "mock"  the demo mocks in ../mock (state in localStorage, sign-in code 123456)
//   "supabase"       the typed functions in ../queries, against the Supabase of .env.local
//
// Any other value throws: a typo must not silently show the demo data.

export const DORM_DATA_SOURCES = ["mock", "supabase"] as const;
export type DormDataSource = (typeof DORM_DATA_SOURCES)[number];

export function dormDataSource(
  value: string | undefined = process.env.NEXT_PUBLIC_DORM_DATA_SOURCE,
): DormDataSource {
  if (value === undefined || value === "") return "mock";
  if ((DORM_DATA_SOURCES as readonly string[]).includes(value)) return value as DormDataSource;
  throw new Error(
    `NEXT_PUBLIC_DORM_DATA_SOURCE must be "mock" or "supabase" (or unset), not "${value}".`,
  );
}
