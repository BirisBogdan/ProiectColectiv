# UBB Campus

A PWA for Babeș-Bolyai students. The current sprint builds a minimal **StudyRoom Finder**: which rooms are free right now, served by Next.js route handlers that read the rooms, the timetable and the status from Supabase.

- `TODO.md`: the 8 tasks of the current sprint and the team workflow.
- `CLAUDE.md`: how the repo is meant to work and why.
- [`docs/documentatie.md`](docs/documentatie.md): the project documentation in Romanian: architecture, data model, modules, local setup, tests and the team.

Everything lives in `apps/web/` (Next.js + TypeScript + Tailwind), with the FMI timetable importer in `scripts/schedule-import/` and the local database setup in `supabase/`.

## Getting started

Requirements: Node 22+ and pnpm (via `corepack enable`).

```bash
corepack enable
pnpm install
pnpm dev            # http://localhost:3000 (needs Supabase, see below)
pnpm lint
pnpm typecheck
pnpm test:run       # unit tests, on the demo data: no database needed
```

### Environment variables (`apps/web/.env.local`)

Copy `apps/web/.env.example` to `apps/web/.env.local` and fill it in:

| Variable | What | Locally |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API URL | `http://127.0.0.1:54321` (`pnpm dlx supabase status`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key (public; RLS protects the data) | "anon key" / "Publishable key" from `pnpm dlx supabase status` |
| `ROOMS_DATA_SOURCE` | `demo` = read `features/rooms/data/` instead of Supabase | only for tests or trying the UI without Docker; never in a deployment |
| `NEXT_PUBLIC_DORM_DATA_SOURCE` | `supabase` (default when unset) = the dorm pages use `features/dorm/queries/`; `mock` = the demo mocks of `features/dorm/mock/` (state in `localStorage`, sign-in code `123456`, a "Date demonstrative" note on the pages) | leave it unset for the real backend: sign-in with the code from Mailpit (http://127.0.0.1:54324), then `DEMO2026`. `mock` only for tests or trying the UI without Docker, never in a deployment. Restart `pnpm dev` after changing it |

Without the Supabase variables (and without `ROOMS_DATA_SOURCE=demo`) the room routes answer 500 with "Supabase is not configured": the app never shows the demo rooms by accident.

#### Dorm pages: mock or Supabase

The dorm pages import their data only from `apps/web/features/dorm/backend.ts`, which picks a source with `NEXT_PUBLIC_DORM_DATA_SOURCE`:

- `features/dorm/backend-contract.ts`: the `DormBackend` interface, every function the pages may call, as they call it.
- `features/dorm/sources/mock.ts`: the demo mocks (only with `NEXT_PUBLIC_DORM_DATA_SOURCE=mock`: the unit tests and `pnpm test:e2e` set it).
- `features/dorm/sources/supabase.ts`: the typed functions of `features/dorm/queries/`. Every function is wired, sign-in included (`features/dorm/queries/auth.ts`, TODO-51); none falls back to the mocks.

A new dorm feature (for example expenses, TODO-55, or loans, TODO-56) adds its functions to `DormBackend`, a mock for them in `features/dorm/mock/`, its line in each source and its name in the export list of `backend.ts`; `pnpm typecheck` names any source that is missing one. The pages never import `features/dorm/mock/` or `features/dorm/queries/` directly.

## Local Supabase (Windows)

Requirements: [Docker Desktop for Windows](https://www.docker.com/products/docker-desktop/) (with WSL 2 backend enabled and running).

1. Start Docker Desktop and wait until the engine is running.
2. From the repository root in PowerShell or Terminal, start the local Supabase stack, apply migrations + seed, and run the pgTAP tests:

```powershell
pnpm dlx supabase start
pnpm dlx supabase db reset
pnpm dlx supabase test db
```

With the stack running and `apps/web/.env.local` filled in, `pnpm dev` shows the rooms from the database, and `pnpm --filter web test:integration` runs the server functions against it (after `db reset`, so the demo seed is there).

To regenerate TypeScript database types after a schema change:

```powershell
pnpm dlx supabase gen types typescript --local > apps/web/lib/supabase/database.types.ts
```

To stop the local containers when done:

```powershell
pnpm dlx supabase stop
```
