# UBB Campus

A PWA for Babeș-Bolyai students. The current sprint builds a minimal **StudyRoom Finder**: which rooms are free right now, served by Next.js route handlers that read the rooms, the timetable and the status from Supabase.

- `TODO.md`: the 8 tasks of the current sprint and the team workflow.
- `CLAUDE.md`: how the repo is meant to work and why.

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

Without the Supabase variables (and without `ROOMS_DATA_SOURCE=demo`) the room routes answer 500 with "Supabase is not configured": the app never shows the demo rooms by accident.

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
