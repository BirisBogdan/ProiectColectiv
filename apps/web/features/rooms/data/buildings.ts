import type { Building } from "../types";

// Since TODO-31 the app reads Supabase; this file is only a fixture for the unit and end-to-end
// tests (ROOMS_DATA_SOURCE=demo, server/demo-source.ts). Keep it in step with supabase/seed.sql.

export const buildings: Building[] = [
  {
    id: "fmi-central",
    name: "Clădirea Centrală",
    faculty: "FMI",
    address: "Str. Mihail Kogălniceanu 1",
  },
  {
    id: "fsega",
    name: "FSEGA",
    faculty: "FSEGA",
    address: "Str. Teodor Mihali 58-60",
  },
];
