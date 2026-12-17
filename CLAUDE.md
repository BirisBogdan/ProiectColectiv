# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Status: mostly a plan.** Only the first sprint's skeleton exists: `apps/web/` (Next.js + TypeScript + Tailwind, Vitest, Playwright end-to-end tests in `apps/web/tests/e2e/` with their `e2e` CI job), the pnpm workspace and the `web` CI job. `scripts/schedule-import/` now holds a first FMI parser (TODO-17): it downloads the FMI room timetables itself (TODO-26, all network code in `schedule_import/fetch.py`) or reads pages saved by hand with `--from-file`, and with `--dry-run` writes nowhere, with `--write` it checks the rows and loads them into Supabase as a new batch (TODO-27, `schedule_import/load.py`, SQL functions `activate_schedule_batch` / `reject_schedule_batch`); the real FMI room catalog (TODO-28) is in `scripts/schedule-import/catalog/*.csv` and `python -m schedule_import.catalog --write` upserts it through the SQL function `upsert_room_catalog` (capacity and floor may be null = not checked yet, never guessed; pseudo-rooms `Virtual`, `Catedra`, `neprecizat` are excluded), and its `importer` CI job runs `pytest`. The PWA shell exists (TODO-23): `apps/web/public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, `public/icons/` and `components/RegisterServiceWorker.tsx`; the service worker registers only in production and never caches `/api/*`. `supabase/` now holds the local config, migrations and RLS policies for `faculties`, `buildings`, `rooms` and `room_schedule`, the `room_status` SQL function, demo `seed.sql`, pgTAP tests in `supabase/tests/` the `room_reports` table with `report_room_problem` and the view `room_recent_reports` (TODO-36; the app still serves `POST /api/rooms/[id]/reports` and `recentReports` from memory, until it reads Supabase) and generated types in `apps/web/lib/supabase/database.types.ts`. **The web app reads the rooms, the timetable and the status from Supabase** (TODO-31): `features/rooms/server/source.ts` picks the source, `supabase-source.ts` calls the SQL functions `rooms_with_status` and `room_day_entries` (migration `rooms_public_read`) with the client of `apps/web/lib/supabase/server.ts`; the demo files in `features/rooms/data/` are only fixtures for the unit and end-to-end tests (`ROOMS_DATA_SOURCE=demo`). `floor-plans.ts` stays hand-written (OQ-6). Check-ins are in the database too (TODO-34): `features/rooms/server/checkins.ts` calls `checkin_room` and `checkout` and reads `room_checkin_counts` (readable by `anon` since migration `checkin_counts_public`), one query for a whole list; its in-memory store is only for the tests. Their counts also arrive live (TODO-35): a trigger (migration `checkin_counts_broadcast`) sends `{ room_id, active_count }`, never `user_id`, on the public Realtime broadcast topic `room-checkins`, and `features/rooms/live-checkins.ts` keeps one channel per page for `RoomList` and `RoomHeader` (client in `apps/web/lib/supabase/browser.ts`, which is null without Supabase configured); expiry sends no event, so the 60-second refresh stays as the fallback. Reports are still served from memory. The Module C pages for login, `/dorm` (join with a code), laundry, maintenance reports (TODO-51..53) and announcements with "Trimite pe WhatsApp" (a plain `wa.me` link, TODO-54) run on **Supabase** by default (**demo mocks** only when asked for): the pages import only from `apps/web/features/dorm/backend.ts`, which picks a source with `NEXT_PUBLIC_DORM_DATA_SOURCE` (`features/dorm/lib/data-source.ts`): unset or `supabase` = `features/dorm/sources/supabase.ts` over `features/dorm/queries/`, `mock` = `features/dorm/sources/mock.ts` over `features/dorm/mock/` (state in `localStorage`, sign-in code `123456`, a demo note on the pages; the unit tests and `pnpm test:e2e` set it, a deployment never does), sign-in included (`queries/auth.ts`, TODO-51: `signInWithOtp` with `emailRedirectTo` = `/auth/callback?next=...`, `verifyOtp`, and a session store fed by `onAuthStateChange`, `undefined` until Supabase answers). Both sources implement `DormBackend` (`features/dorm/backend-contract.ts`); a new dorm feature adds its functions there and to both sources. On the mocks the pages enforce none of the RLS or booking rules below. Sign-in itself exists (TODO-41): the `@stud.ubbcluj.ro` hook, `profiles`, the session clients, `proxy.ts` and the magic-link callback (§3.1), but `proxy.ts` guards `/dorm` only when the source is `supabase` (the default), since on the mock source the pages keep their demo session in the browser. `.github/scripts/` and `.claude/skills/` are **not in the repo yet**; they return with their backlog items. Every path, command and rule for them is the *intended* shape. When something lands, make this file true or change it; never leave a claim here that the code contradicts. `TODO.md` is the current sprint; read it before starting any piece of work.
>
> **IDs:** every `TODO-NN` and `OQ-N` in this file refers to the full backlog, not to `TODO.md`, whose sprint items are numbered separately. The backlog is out of the repo for now; read it with `git show d7acbd8:TODO-backlog.md`.

UBB Campus is a PWA for Babeș-Bolyai students with a shared core (account, profile, notifications, search, admin) and three modules:

- **A. StudyRoom Finder**: which seminar/lecture rooms in FMI (later FSEGA) are free right now, computed from the imported faculty timetable plus student check-ins.
- **B. Tutor / Skill-Swap**: senior students help juniors on hard subjects (SDA, Baze de Date, SO), paid in points, swapped hours, or money settled *outside* the app.
- **C. Dorm Manager**: for Hașdeu and Economica residents: laundry booking, maintenance reports to the administrator, later room expenses, announcements and lending items between neighbours.

Each module has an **MVP** and an **Extra** list. Extras are `[POSTPONED]` in TODO.md until the MVP is validated; do not build them early.

---

## 1. Repository layout

| Dir | Stack | Deploy |
|---|---|---|
| `apps/web/` | Next.js (App Router) + TypeScript + Tailwind, installable PWA | Vercel |
| `supabase/migrations/` | PostgreSQL schema, RLS policies, functions, as timestamped SQL | `supabase db push` from CI |
| `supabase/functions/` | Supabase Edge Functions (Deno/TS): notifications, emails, scheduled jobs | `supabase functions deploy` from CI |
| `supabase/seed.sql` | Faculties, buildings, FMI rooms, dorms, laundry machines, demo users | local + dev only |
| `scripts/schedule-import/` | Python (BeautifulSoup / Playwright) timetable importer, one adapter per faculty | GitHub Actions cron |
| `.github/workflows/` | CI (lint, typecheck, tests, hygiene) and the import cron | — |
| `.github/scripts/` | Dependency-free Python checks for the docs (`todo_index.py`, `doc_claims.py`) | — |
| `.claude/skills/` | Team-written procedures (`verify`, `data-layer`, `auth-security`) | — |

Suggested tree inside `apps/web/`:

```
apps/web/
  app/
    (auth)/login/            # OTP / magic-link sign-in
    (app)/rooms/             # Module A
    (app)/tutors/            # Module B
    (app)/dorm/              # Module C
    (app)/search/            # global search
    (app)/settings/
    admin/                   # admin panel, role-gated
    api/                     # Next.js route handlers (thin; heavy logic lives in Postgres or Edge Functions)
  components/ui/             # shared UI kit
  features/rooms|tutors|dorm|core/   # module code: queries, hooks, components
  lib/supabase/              # browser + server clients, generated types
  lib/i18n/                  # RO / EN messages
  public/manifest.webmanifest, sw.js
  tests/unit/ (Vitest)  tests/e2e/ (Playwright)
```

How it hangs together, and why:

- **Supabase is the backend.** Auth, Postgres, Realtime (chat, room status), Storage (photos). We do not write our own API server for the MVP. Business rules that must hold no matter who calls (invite codes, booking overlaps, point balances) live **in the database** as constraints, RLS policies or SQL functions, not only in React code, because the browser talks to Postgres directly.
- **Next.js route handlers and Edge Functions are for things the database cannot do**: sending email (Resend), Web Push, calling external sites, cron work.
- **The timetable importer is a separate Python program** because scraping is a different job with a different failure mode: it can break when a faculty changes its site, and when it does the app must keep working on the last good import plus admin corrections (§3.3).
- **Two environments**, `dev` and `prod`, each a Supabase project plus a Vercel environment (TODO-04). Preview deployments use `dev`.

Things that hold this up, all easy to undo by accident:
1. **RLS is enabled on every table**, including lookup tables. A table without a policy is a public table. (TODO-52)
2. **The `@stud.ubbcluj.ro` restriction is enforced server-side** (auth hook), not only by the login form. (TODO-08)
3. **No money moves through the app.** The "money" exchange type is a label on an agreement, nothing more. (TODO-32)
4. **Generated DB types are committed** (`apps/web/lib/supabase/database.types.ts`) and regenerated with every migration.

## 2. Commands

Package manager: pnpm (OQ-5). The whole-repo (including `pnpm test:e2e`), web app, local Supabase and importer commands work today.

```bash
# whole repo
pnpm install
pnpm lint            # eslint
pnpm typecheck       # tsc --noEmit
pnpm test:run        # Vitest once. `pnpm test` is watch mode and never exits, do not use it in CI or from an agent
pnpm test:e2e        # Playwright: rooms, room request and dorm journeys on demo data (ROOMS_DATA_SOURCE=demo,
                     # NEXT_PUBLIC_DORM_DATA_SOURCE=mock); builds and starts the app on port 3100, no Supabase needed.
                     # First time: pnpm --filter web exec playwright install chromium

# web app
pnpm --filter web dev
pnpm --filter web vitest run path/to/file.test.ts   # one test

# database (Supabase CLI, Docker required)
supabase start                       # local stack
supabase migration new <name>        # new SQL migration
supabase db reset                    # re-apply migrations + seed.sql
supabase gen types typescript --local > apps/web/lib/supabase/database.types.ts
supabase test db                     # pgTAP tests for RLS and constraints

# timetable importer
cd scripts/schedule-import
python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
python -m schedule_import --faculty fmi --dry-run --from-file tests/fixtures/C310.html   # print rows, write nothing
python -m schedule_import --faculty fmi --dry-run --building fsega --building dc     # download, print rows, write nothing
python -m schedule_import --faculty fmi --write --building fsega --building dc       # check, then load into Supabase (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
python -m schedule_import.catalog --codes orar.json   # does the room catalog cover every timetable code?
python -m pytest
```

## 3. Subsystems that are easy to break

### 3.1 Authentication and roles
- Sign-in is email OTP / magic link via Supabase Auth, **for `@stud.ubbcluj.ro` students or allowlisted faculty staff** (TODO-08, sprint TODO-68). The check lives in a Supabase *before-user-created* auth hook (`public.hook_before_user_created`, originally migration `profiles_and_student_hook`, extended by `faculty_admins`, enabled in `supabase/config.toml` under `[auth.hook.before_user_created]`); it accepts `@stud.ubbcluj.ro` or an email explicitly listed in `public.staff_allowlist` (never the whole `@ubbcluj.ro` domain). The login form checks (`isStudentEmail` and `isStaffEmail` in `features/dorm/lib/auth.ts`) are convenience only. Changing one without the other either locks users out or lets anyone in.
- The sign-in email (`supabase/templates/sign-in-code.html`) carries both the 6-digit code and the magic link; the link lands on `app/(auth)/auth/callback`, which exchanges the code for a session. Email confirmations are on, because Supabase cannot switch password sign-up off: a password sign-up gets no session until it proves it owns the address.
- Session clients: `lib/supabase/client.ts` (browser) and `createSessionServerSupabase()` in `lib/supabase/server.ts`, both with `@supabase/ssr` cookies. `apps/web/proxy.ts` refreshes the session and sends `/dorm` without one to `/login?next=...`; `/rooms` stays public.
- Roles: `student` (default), `admin`, per-dorm `dorm_admin` (OQ-3), and per-faculty `faculty_admin` (sprint TODO-68, migration `faculty_admins`, `user_roles.faculty_id`). Roles live in `public.user_roles` read by RLS (`is_faculty_admin`, `my_admin_faculties`, wrapper `getMyRoles()` in `features/core/queries/roles.ts`), never in client-editable `user_metadata`. Triggers keep `user_roles` in sync with `public.staff_allowlist` (which has RLS with no client policies): signing up grants the allowlisted role, and deleting a row from `staff_allowlist` revokes the role without deleting the `auth.users` account.
- A `profiles` row is created by a trigger on `auth.users` insert (`handle_new_user`, `display_name` = the part of the email before `@`). If you add a required profile column, the trigger must fill it, or sign-up breaks. Users read and change only their own row, and only `display_name`.

### 3.2 Database, migrations and RLS
- Schema changes only through `supabase/migrations/`. Never edit the dev/prod schema from the dashboard; the next `db push` will not know about it.
- Every new table ships in the same migration with: `enable row level security`, its policies, and a pgTAP test proving a stranger cannot read or write it (TODO-52).
- **Public tables (decided in TODO-31):** `faculties`, `buildings`, `rooms`, `room_schedule` and `teaching_periods` are readable by `anon`, because the faculty already publishes them and `/rooms` works without sign-in. Nothing else is public by default; writes to them stay with the importer (`service_role`). The app reads them with the anon key (`lib/supabase/server.ts`), so no server key is needed for them.
- **Dorm core (TODO-42, migration `dorm_core`):** `dorms`, `dorm_rooms`, `dorm_members` (one active row per person, `left_at` for history), `laundry_machines` and `user_roles` (`admin`, or `dorm_admin` with a `dorm_id`) exist, with RLS: `dorms` readable by any signed-in user, rooms and machines only by the dorm's members and its `dorm_admin`, memberships and roles only your own. No client can write to them; joining is only through the invite-code function (TODO-43). Every later dorm table builds its RLS on the `security definer` helpers `my_dorm_id()`, `my_dorm_room_id()`, `is_dorm_member(dorm_id)` and `is_dorm_admin(dorm_id)`; roommates are read only through `my_roommates()`, by display name. `seed.sql` has a demo dorm and three demo users (local only). The app reads it with `getMyDorm()` in `features/dorm/queries/dorm.ts`.
- **The rest of the dorm backend (sprint TODO-46, 48, 49, 50, on top of the invites and laundry bookings of TODO-43 and 44):** one migration and one pgTAP file each: `maintenance_reports` (with the private bucket `maintenance-photos`), `announcements`, `expenses` / `expense_splits` / `settlements`, `loan_requests`. Clients never write these tables: every write is a `security definer` SQL function, and other people appear only by `display_name` (never an email; user ids only to roommates, in `room_balances()`). `seed.sql` adds demo data for each (local only); the extra demo users live outside rooms 101 and 204, which `dorm_core.test.sql` expects unchanged.
- **Laundry machines (TODO-45, migration `laundry_machine_issues`):** students report a problem with `report_machine_issue` (one open report per person and machine); only the machine's `dorm_admin` calls `set_machine_status`, `count_future_bookings`, `add_laundry_machine` and `rename_laundry_machine`. Out of order or retired cancels the machine's future bookings with `cancel_reason = 'machine_out_of_order'`; back to working closes its open reports. 3 `not_working` reports from different people in 24 hours set `possibly_broken` in `laundry_day()` ("Posibil defectă"), but the machine stays bookable: only the `dorm_admin` takes it out of service. The trigger `laundry_bookings_machine_working` refuses an active booking on a machine that is not working, for every writer, under a row lock that `set_machine_status` also takes; do not drop it, or a booking racing an "out of order" survives it. Wrappers in `features/dorm/queries/machines.ts`.
- **Errors of the dorm functions:** an expected problem is `raise exception '<key>'` (errcode `P0001`, the key as the message: `slot_taken`, `room_full`, ...). `features/dorm/queries/errors.ts` maps the key to the typed unions of `features/dorm/types.ts`, so a page can show the right message. A new key needs both the SQL and the union; an unknown key arrives as `"failed"`.
- Simplified model from the spec: `users, profiles, faculties` · `rooms, room_schedule, room_checkins, room_reports` · `subjects, tutor_offers, help_requests, sessions, reviews, point_transactions, messages` · `dorms, dorm_rooms, dorm_members, laundry_machines, laundry_bookings, expenses, expense_splits, maintenance_reports, loan_requests` · `notifications, device_tokens`. It is missing tables the features need (blocks, content reports, consents, notification preferences, buildings, …); see TODO-53.

### 3.3 Timetable import (Module A)
- `scripts/schedule-import/` has one **adapter per faculty** behind a common interface (`fetch() -> raw`, `parse(raw) -> list[ScheduleRow]`). FMI first (TODO-17); FSEGA is a separate adapter (TODO-28). Faculty formats differ and change without notice, so never put faculty-specific parsing in the shared code.
- An import writes a new batch and swaps it in only if it passes sanity checks (row count not far below the previous import, every room code known). A failed or suspicious import **keeps the last good batch** and alerts (Sentry), it never empties `room_schedule`.
- **Admin overrides win over imported rows** (TODO-18). They live in their own table and are never overwritten by an import. If you merge them into `room_schedule`, the next import silently erases admins' corrections.

### 3.4 Room status (Module A)
- Status (`free` / `occupied` / `free until HH:MM`) is **computed at read time** from schedule + overrides + live check-ins + recent reports (TODO-19). It is not a stored column; a stored status goes stale the minute a class ends.
- Time is evaluated in `Europe/Bucharest`. Store `timestamptz`, compare in that zone. Week parity (săptămână pară/impară) and semester dates come from the import, not from guesswork.
- Check-ins expire (default 2 h, TODO-22). A check-in without expiry makes a room look busy forever.
- **Room requests (sprint TODO-69, migration `room_requests`):** students submit requests via `create_room_request` (`features/rooms/queries/requests.ts`); only `faculty_admin` accounts approve/reject them (sprint TODO-70). A GiST exclusion constraint prevents overlapping `approved` rows on the same room, while `pending` rows may overlap. `expired` is never stored: `my_room_requests()` computes it when `status = 'pending' and starts_at <= now()`. `room_has_scheduled_class()` enforces schedule overlap checks against `room_schedule` and `teaching_periods`.
- **Deciding on a request (sprint TODO-70, migration `room_request_decisions`):** an `approved` request is the only way the app reserves a room, and only the `faculty_admin` of the room's faculty can approve one. `approve_room_request` (checks the timetable again, rejects the overlapping `pending` requests with an automatic note, returns how many), `reject_room_request` and `cancel_approved_room_request` (both need a note of at least 5 characters) allow only `pending → approved | rejected` and `approved → cancelled`. Approvals on one room are serialised by a lock on the `rooms` row, taken before the request's own lock: keep that order in any new function that approves. Every decision sets `decided_by` / `decided_at` and clears `student_seen_at` (the student's badge). `admin_room_requests()` lists the requests of the caller's faculties with the student's `display_name`, never the email. The pages get these functions from `features/rooms/request-source.ts`, which follows `NEXT_PUBLIC_DORM_DATA_SOURCE` like the dorm pages: Supabase by default, the mock (`features/rooms/mock/requests.ts`, same error codes as the SQL) only for the tests. The numbers of the rules are in `features/rooms/request-rules.ts`; change them there and in the migration together.
- **An approved request occupies the room (sprint TODO-71, migration `room_status_approved_requests`):** `room_status` counts the approved intervals next to the classes, so the list, the filters and the plan follow. They come from `room_approved_intervals(p_at, p_room_id)` (the week of `p_at`), the one `security definer` window from the public to `room_requests`: it returns the room, the day and the times, and must never return the student, the reason, the number of people or the note. Outside the teaching periods a room is `occupied` during an approved request and `unknown` otherwise, never `free`. In the app these are `ScheduleEntry` rows with `kind: "approved_request"` (no `kind` = a class), shown as „Rezervată (aprobat de decanat)”. `computeStatus` / `entriesToday` are the TypeScript twins: change both sides together.

### 3.5 Points ledger (Module B)
- `point_transactions` is **append-only**. A balance is the sum of a user's rows, never a column someone can update. Corrections are new compensating rows.
- Points are earned when a session is marked completed by **both** sides (or by the learner), spent when it is booked. The exact rule is OQ-2; whatever it is, it lives in one SQL function, not in the UI.
- "Money" sessions record only that the parties agreed to settle outside the app. No amounts, no payment links (risk: legal + security).

### 3.6 Chat (Module B)
- `messages` is read through Supabase Realtime with RLS limiting rows to the two participants. Blocking (TODO-48) must be enforced in the insert policy, not just hidden in the UI.

### 3.7 Laundry booking (Module C)
- No two active bookings may overlap on the same machine: a Postgres **exclusion constraint** on `(machine_id, tstzrange(start, end))` where status is active (TODO-42). The UI's greyed-out slots are a hint; the constraint is the rule.
- Only members of the machine's dorm may book (RLS via `dorm_members`).

### 3.8 Dorm membership and invite codes (Module C)
- Joining a room/dorm is by invite code only (TODO-41). Codes are random, single-dorm, expiring and revocable; redeeming one is a SQL function so the rules hold for every client.
- In the dorm SQL functions, a permission check that compares with the caller's room must not use a bare `=` (use `is not distinct from` or `coalesce(..., false)`): for someone without a room `my_dorm_room_id()` is null, and `not (null = x or false)` is null, which `IF` treats as false and lets through.

### 3.9 Notifications and email
- Web Push via VAPID keys + `device_tokens`; email via Resend. Both sent from Edge Functions, never from the browser.
- Every notification goes through one function that checks the user's per-module preferences (TODO-12). Calling Resend or Push directly skips the opt-out, which is also a GDPR problem.
- The maintenance-report email to the dorm administrator (TODO-47, `supabase/functions/maintenance-report-email/`) is generated from the report; the recipient address per dorm is configuration, not user input: a row in `dorm_admin_contacts`, readable only with `service_role`, added with SQL by whoever runs the project.
  - It starts from a Database Webhook on insert into `maintenance_reports` (locally a trigger at the end of `supabase/seed.sql`, using `pg_net`; on a hosted project the webhook is made in the dashboard, with its own URL and the same `x-webhook-secret`). The function answers 202 at once and works in the background, because it waits a few seconds for the photo upload (`PHOTO_WAIT_MS`).
  - The email holds the category, place, time in Romanian time, the author's display name and a signed photo link (7 days). Never the student's email address (OQ-3). Text a student typed is escaped (`escapeHtml`).
  - One email per category and place in 2 hours (`ANTI_SPAM_WINDOW_MS`); the reason a report got no email is in `maintenance_reports.email_error`, and `emailed_at` says when it left.
  - Without `RESEND_API_KEY` the email is only written to the function's log. Send through `_shared/email.ts` (TODO-57 uses it too). Locally: `Copy-Item supabase/functions/.env.example supabase/functions/.env`, then `pnpm dlx supabase functions serve --env-file supabase/functions/.env`. Tests: `deno test supabase/functions/`.
- The laundry reminder (TODO-57, `supabase/functions/laundry-reminders/`) emails a student 30 minutes before a booking: columns `remind` (the student's choice, default true, changed only through `set_laundry_reminder`) and `reminder_sent_at` on `laundry_bookings`. A scheduler (pg_cron + pg_net every 5 minutes; locally the block at the end of `seed.sql`, on a hosted project Integrations > Cron in the dashboard, with the function's URL and the same `x-webhook-secret`) calls the function. It claims each booking with an update that only succeeds while `reminder_sent_at` is null, then sends, so one booking never gets two emails; if the send fails it releases the claim and the next run retries. The "Adaugă în calendar" button builds an `.ics` in the browser (`features/dorm/lib/ics.ts`, times in UTC, alarm 30 minutes before).
- The room request emails (TODO-72, `supabase/functions/room-request-email/`): a new request emails the faculty's address, and the faculty's answer (approved, rejected, or an approval taken back) emails the student. The faculty's address is configuration, like the dorm's: a row in `faculty_admin_contacts`, readable only with `service_role`, added with SQL (the demo one is `secretariat.fmi@example.test`).
  - It starts from a Database Webhook on insert into `room_requests` and on update of `status` (locally the `room_request_email_webhook` trigger at the end of `supabase/seed.sql`, using `pg_net`; on a hosted project the webhook is made in the dashboard, with its own URL and the same `x-webhook-secret`). The function answers 202 at once and works in the background.
  - The rules are in `rules.ts` (`planNotification`): the student's own cancellation (`decided_by` empty) sends nothing, and the requests rejected on their own when the admin approves an overlapping one do get the email, with the automatic note. `room_requests.notified_status` holds the status the last email was about; it is claimed with an update before sending, so a repeated webhook call sends nothing, and released if sending fails.
  - The email to the faculty names the student by display name only; the student's address is read from auth inside the function and is never copied to a table the app can read. Times are Romanian time. Links use `SITE_URL` (default `http://localhost:3000`). Without `RESEND_API_KEY` the email is only written to the function's log, as for TODO-47. Tests: `deno test supabase/functions/`, `supabase/tests/room_request_emails.test.sql`.

### 3.10 Privacy, moderation, GDPR
- Explicit consent at sign-up, recorded with version and timestamp (TODO-49). Changing the policy text means a new version and re-consent. **Built (sprint TODO-61, migration `consents`):** the text is `docs/privacy-policy.md`, its version is `public.current_policy_version()` (the one place; a new text = a new migration replacing that function), `accept_consent(p_version)` records it, `has_current_consent()` / `my_consent_status()` read it, wrappers in `features/core/queries/consents.ts`. The rule is the trigger `require_consent(<owner column>)` on every dorm table a student writes (`dorm_members`, `dorm_invites`, `laundry_bookings`, `laundry_machine_issues`, `maintenance_reports`, `announcements`, `expenses`, `settlements`, `loan_requests`, and `lender_id` updates): a signed-in user writing their own row without consent to the current version gets `consent_required`. A new dorm table holding user data adds the same trigger in its migration. Leaving, cancelling and deleting never need consent. `seed.sql` gives consent to every demo user except `demo.nou` (room 104); a pgTAP test whose own users write dorm data inserts their consent first. The dorm wrappers still map `consent_required` to `"failed"`; the consent page (sprint TODO-65) sends the user to accept before they get there: `app/(app)/dorm/layout.tsx` asks `useConsent()` and `pageGate()` (`features/core/lib/consent.ts`) redirects to `/consent?next=...`. That redirect is convenience only; an unreadable status lets the page through, the trigger is the rule. The pages import from `features/core/backend.ts`, which follows `NEXT_PUBLIC_DORM_DATA_SOURCE` (demo version in `features/core/mock/`). `/privacy` renders `docs/privacy-policy.md` at build time (`features/core/lib/policy.ts`: only the Markdown that file uses, blockquotes left out as team notes), so the text has one copy; `DEMO_POLICY_VERSION` must match its version (a unit test checks).
- Account deletion (TODO-50) must remove or anonymise the user's rows in **every** table. Any new table holding user data adds itself to the deletion function in the same PR. **Built (sprint TODO-62, migration `delete_my_account`; updated in sprint TODO-69):** `delete_my_account()` (wrapper `deleteMyAccount()` in `features/core/queries/account.ts`; the page is `/settings/account`, which needs a session but not the consent) **deletes** `room_checkins`, `room_reports`, `room_requests` (`requested_by`, freeing any approved room), `laundry_bookings`, `laundry_machine_issues`, `loan_requests` (both sides), `dorm_invites`, non-official `announcements`, `user_roles`, `dorm_members`, `consents`, `profiles` and the `auth.users` row, and **anonymises** (id set to null) `room_requests.decided_by`, official `announcements`, `maintenance_reports` (photo removed), `expenses.paid_by` / `created_by`, `expense_splits` and `settlements`, so roommates' balances do not change. Those anonymised columns are nullable with `on delete set null`; readers show a null person as "Fost rezident" (`room_balances()` gives them the id `00000000-0000-0000-0000-000000000000`, `FORMER_RESIDENT_ID` in `features/dorm/queries/expenses.ts`), and permission checks against them use `is [not] distinct from` (§3.8). Report photos are files, which SQL cannot remove: the wrapper removes `my_report_photo_paths()` through the Storage API first, and the function refuses with `photos_remaining` while any is left. `supabase/tests/delete_account.test.sql` fails when a public table gets a column holding a user id (a foreign key to `auth.users` / `profiles`, or a uuid named like `user_id`, `created_by`, `reporter_id`) that is not in its handled list, and checks that every handled column is emptied: a new column goes into the function, the list and the test's setup.
- Reporting and blocking exist from day one for chat, reviews and posts (TODO-48), not as an Extra.

## 4. Deliberate oddities

- **Two answers to "is this room free?", on purpose.** The timetable says a room is free; a student report says it is occupied. The UI shows the computed status *with* the live signal ("free per timetable, 2 people checked in"). Do not collapse them into one boolean; the disagreement is the information.
- **Three exchange types, but only one is a ledger.** Points are tracked; hours and money are agreements recorded for reputation only. Do not unify them into one "price" field.

## 5. Conventions

- **Language:** user-facing strings in Romanian and English via `lib/i18n` (Romanian is the default). Code, identifiers, comments, commits and these docs in English.
- Table and column names: `snake_case`, plural tables, as in the spec model. Do not rename spec tables without a TODO item; other docs and the team refer to them by name.
- Path alias `@/` → `apps/web/`.
- Timestamps are `timestamptz`; display in `Europe/Bucharest`.
- Photos go to Supabase Storage in per-feature buckets with RLS; strip EXIF before upload.
- **TODO.md rules** (repeated from TODO.md):
  - Never delete or cross out an item; mark it `[DONE]` and keep the text.
  - IDs are permanent; never renumber or reuse. New items go at the end of their section with the next free ID.
  - Anything found open during other work goes into TODO.md, with why it was not done and what deciding it needs. Reporting it in chat is not recording it.
  - Changing an item is two edits: the heading and its Index row.

## 6. Known gaps

Deliberate or unresolved; do not assume these are safe.

- **Local `supabase` commands need Docker.** They work with Docker Desktop (`pnpm dlx supabase ...`). Since TODO-31 the web app reads the rooms from Supabase, so `pnpm dev` needs the local stack and `apps/web/.env.local` (README). The importer downloads the FMI timetable itself (TODO-26; `--building fsega --building dc` keeps only those buildings) or reads saved pages (`--from-file`); with `--write` it checks the batch and loads it into Supabase (TODO-27); a rejected batch keeps the last good one. The faculty's consent for automatic reads (OQ-8) still has to be recorded.
- **`/dorm` is guarded by `proxy.ts` only when the source is `supabase` (the default).** On the mock source the pages sign in with the demo mock (session in `localStorage`, code `123456`), which `proxy.ts` cannot see, so there it lets every request through and the client-side check in `app/(app)/dorm/layout.tsx` is the only guard. When `supabase` becomes the default source (sprint TODO-63), make the guard the default too (drop the data-source condition in `proxy.ts`).
- **The dorm pages do not use the dorm backend yet.** The SQL functions and their typed wrappers in `features/dorm/queries/` exist (sprint TODO-43..50 except TODO-47, same names and result types as the mocks), and `NEXT_PUBLIC_DORM_DATA_SOURCE=supabase` switches the pages to them, and since sprint TODO-51 that source signs in with Supabase too, and since sprint TODO-63 it is the default: `mock` has to be asked for. The expenses and loans pages (TODO-55, 56) are in `DormBackend` too, on both sources.
- **Account deletion, small gaps** (§3.10): "Fost rezident" comes from SQL in Romanian, not from `lib/i18n`. The settle-up plan can suggest paying "Fost rezident", which `record_settlement` refuses (`invalid`).
- **Data model is incomplete (TODO-53).** Blocks, content reports and notification preferences have no tables yet (consents exist since sprint TODO-61). The dorm core and `user_roles` exist (TODO-42), but nobody can be granted a role from the app: roles are inserted by the database owner until OQ-3 says who the dorm administrators are.
- **Only FMI's timetable format is targeted (TODO-17, TODO-28).** FSEGA rooms will show as "unknown", not "free", until its adapter exists; never default an unknown room to free.
- **Who the dorm administrator is, and their email, is unknown (OQ-3, TODO-44).**
- **Expenses and loans are in the data model but not in the feature list (OQ-7, TODO-46, TODO-47).** Their tables and functions exist now (sprint TODO-49, 50), built because the stage 5 notes in `TODO.md` asked for them; OQ-7 is still open.
- **Points rules are undecided (OQ-2, TODO-32).** Until decided, do not award points automatically.
