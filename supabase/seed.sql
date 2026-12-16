-- Demo seed data copied from apps/web/features/rooms/data/ (not the real UBB catalog or timetable).
-- Applied automatically by `supabase db reset`.

insert into public.faculties (id, name) values
  ('FMI', 'Facultatea de Matematică și Informatică'),
  ('FSEGA', 'Facultatea de Științe Economice și Gestiunea Afacerilor');

insert into public.buildings (id, name, faculty, address) values
  ('fmi-central', 'Clădirea Centrală', 'FMI', 'Str. Mihail Kogălniceanu 1'),
  ('fsega', 'FSEGA', 'FSEGA', 'Str. Teodor Mihali 58-60');

insert into public.rooms (id, building_id, code, floor, capacity, has_outlets, has_projector) values
  ('c-510', 'fmi-central', 'C510', 5, 40, true, true),
  ('c-512', 'fmi-central', 'C512', 5, 30, true, false),
  ('l-001', 'fmi-central', 'L001', 0, 24, true, false),
  ('2-i', 'fmi-central', '2/I', 1, 100, false, true),
  ('5-i', 'fmi-central', '5/I', 1, 80, false, false),
  ('gamma', 'fmi-central', 'Gamma', 0, 150, true, true),
  ('s-10', 'fsega', 'S10', 1, 20, false, false),
  ('s-12', 'fsega', 'S12', 1, 35, true, true),
  ('a-101', 'fsega', 'A101', 1, 120, false, true);

-- Demo schedule rows (subset of apps/web/features/rooms/data/schedule.ts).
-- Demo batches: the demo rows below belong to one active batch per faculty, so the first real
-- import of a faculty replaces its demo rows (TODO-27). row_count = the rows listed below.
insert into public.schedule_import_batches (faculty_id, row_count, status, reason) values
  ('FMI', 8, 'active', 'demo seed'),
  ('FSEGA', 2, 'active', 'demo seed');

insert into public.room_schedule (batch_id, room_id, day, start_time, end_time, subject, group_name, parity)
select b.id, v.room_id, v.day, v.start_time::time, v.end_time::time, v.subject, v.group_name, v.parity
from (values
  ('FMI', 'c-510', 1, '08:00', '10:00', 'Structuri de date și algoritmi', 'Seminar 211', 'all'),
  ('FMI', 'c-510', 1, '10:00', '12:00', 'Baze de date', 'Seminar 212', 'all'),
  ('FMI', 'c-510', 1, '12:00', '14:00', 'Sisteme de operare', 'Seminar 213', 'all'),
  ('FMI', 'c-510', 1, '14:00', '16:00', 'Programare orientată pe obiecte', 'Laborator 214', 'all'),
  ('FMI', 'c-512', 1, '10:00', '12:00', 'Baze de date', 'Seminar 221', 'all'),
  ('FMI', 'c-512', 1, '14:00', '16:00', 'Sisteme de operare', 'Seminar 222', 'all'),
  ('FMI', 'gamma', 4, '08:00', '10:00', 'Sisteme de operare', 'Curs anul 2', 'all'),
  ('FMI', 'gamma', 4, '12:00', '14:00', 'Analiză matematică', 'Curs anul 1', 'even'),
  ('FSEGA', 'a-101', 5, '10:00', '12:00', 'Programare orientată pe obiecte', 'Curs anul 2', 'odd'),
  ('FSEGA', 'a-101', 5, '12:00', '14:00', 'Structuri de date și algoritmi', 'Curs anul 2', 'even')
) as v (faculty_id, room_id, day, start_time, end_time, subject, group_name, parity)
join public.schedule_import_batches b on b.faculty_id = v.faculty_id and b.status = 'active';

-- Demo teaching periods, the same as apps/web/features/rooms/data/calendar.ts
-- (not the official academic calendar). Both ends included.
insert into public.teaching_periods (start_date, end_date) values
  ('2026-09-28', '2026-12-20'),
  ('2027-01-04', '2027-01-17');

-- TODO-42: Module C demo data. DEMO ONLY, local and dev: the pilot dorm (Hașdeu or
-- Economica, which building), its rooms, machines and slot length are not chosen yet.
-- Same dorm, rooms and machines as the frontend mock (apps/web/features/dorm/mock/store.ts).

insert into public.dorms (id, slug, name, campus) values
  ('d0000000-0000-4000-8000-000000000001', 'hasdeu-demo', 'Căminul demo, Hașdeu', 'hasdeu');

insert into public.dorm_rooms (id, dorm_id, number, floor, capacity) values
  ('d0000000-0000-4000-8000-000000000101', 'd0000000-0000-4000-8000-000000000001', '101', 1, 4),
  ('d0000000-0000-4000-8000-000000000102', 'd0000000-0000-4000-8000-000000000001', '102', 1, 3),
  ('d0000000-0000-4000-8000-000000000103', 'd0000000-0000-4000-8000-000000000001', '103', 1, 2),
  ('d0000000-0000-4000-8000-000000000104', 'd0000000-0000-4000-8000-000000000001', '104', 1, 4),
  ('d0000000-0000-4000-8000-000000000201', 'd0000000-0000-4000-8000-000000000001', '201', 2, 3),
  ('d0000000-0000-4000-8000-000000000202', 'd0000000-0000-4000-8000-000000000001', '202', 2, 4),
  ('d0000000-0000-4000-8000-000000000203', 'd0000000-0000-4000-8000-000000000001', '203', 2, 2),
  ('d0000000-0000-4000-8000-000000000204', 'd0000000-0000-4000-8000-000000000001', '204', 2, 4);

insert into public.laundry_machines (dorm_id, label, kind) values
  ('d0000000-0000-4000-8000-000000000001', 'Mașina 1, parter', 'washer'),
  ('d0000000-0000-4000-8000-000000000001', 'Mașina 2, parter', 'washer'),
  ('d0000000-0000-4000-8000-000000000001', 'Mașina 3, etajul 1', 'washer'),
  ('d0000000-0000-4000-8000-000000000001', 'Uscătorul, parter', 'dryer');

-- Three demo users, local only. They sign in with the email code, which Mailpit shows at
-- http://127.0.0.1:54324. The profiles trigger (TODO-41) creates their profiles.
-- demo.rezident1 and demo.rezident2 share room 101; demo.admin lives in 204 and is the dorm_admin.
-- The addresses start with "demo." so they cannot belong to a real student (UBB addresses are
-- firstname.lastname): never seed a project that sends real emails with real-looking ones.
insert into auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001', 'authenticated',
   'authenticated', 'demo.rezident1@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000002', 'authenticated',
   'authenticated', 'demo.rezident2@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000003', 'authenticated',
   'authenticated', 'demo.admin@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', '');

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id in (
  'a0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000003'
);

insert into public.dorm_members (user_id, dorm_room_id) values
  ('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000101'),
  ('a0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000101'),
  ('a0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000204');

insert into public.user_roles (user_id, role, dorm_id) values
  ('a0000000-0000-4000-8000-000000000003', 'dorm_admin', 'd0000000-0000-4000-8000-000000000001');

-- TODO-43: valid demo invite code (DEMO2026) for room 101 (capacity 4, 2 demo residents -> 2 free places).
insert into public.dorm_invites (dorm_room_id, code, created_by, expires_at, max_uses) values
  ('d0000000-0000-4000-8000-000000000101', 'DEMO2026', 'a0000000-0000-4000-8000-000000000003',
   now() + interval '365 days', 2);

-- TODO-48: demo announcements. An official one from the dorm_admin for the whole dorm, one for
-- floor 1 (where room 101 is) and one for the whole dorm from a resident.
insert into public.announcements (dorm_id, floor, author_id, category, title, body, is_official, created_at, expires_at) values
  ('d0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000003', 'water',
   'Oprirea apei calde joi, 08:00-14:00', 'Se schimbă un boiler la subsol. Apa rece merge normal.', true,
   now() - interval '2 hours', now() + interval '3 days'),
  ('d0000000-0000-4000-8000-000000000001', 1, 'a0000000-0000-4000-8000-000000000001', 'noise',
   'Liniște după 22:00, vă rog', 'Avem sesiune, mulțumim pentru înțelegere!', false,
   now() - interval '1 hour', now() + interval '7 days'),
  ('d0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000002', 'lost_found',
   'Am găsit o cheie la spălătorie', 'Cheie cu breloc albastru. O aveți la camera 101.', false,
   now() - interval '30 minutes', now() + interval '3 days');

-- TODO-49: three roommates in room 202 for the expenses demo, and a 30 lei expense paid by
-- demo.coleg1 for all three (balances: +20 lei, -10 lei, -10 lei). Room 101 gets a smaller one.
-- Room 202 rather than 101: the dorm core tests (dorm_core.test.sql) expect 101 as it is.
insert into auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000005', 'authenticated',
   'authenticated', 'demo.coleg1@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000006', 'authenticated',
   'authenticated', 'demo.coleg2@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000007', 'authenticated',
   'authenticated', 'demo.coleg3@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', '');

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id in (
  'a0000000-0000-4000-8000-000000000005',
  'a0000000-0000-4000-8000-000000000006',
  'a0000000-0000-4000-8000-000000000007'
);

insert into public.dorm_members (user_id, dorm_room_id) values
  ('a0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000202'),
  ('a0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000202'),
  ('a0000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000202');

insert into public.expenses (id, dorm_room_id, paid_by, amount_cents, description, spent_on, created_by) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000202',
   'a0000000-0000-4000-8000-000000000005', 3000, 'Detergent și hârtie igienică', current_date,
   'a0000000-0000-4000-8000-000000000005'),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000101',
   'a0000000-0000-4000-8000-000000000001', 2500, 'Bureți și detergent de vase', current_date,
   'a0000000-0000-4000-8000-000000000001');

insert into public.expense_splits (expense_id, user_id, share_cents) values
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 1000),
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 1000),
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000007', 1000),
  ('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 1250),
  ('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 1250);

-- TODO-50: two open loan requests: one from floor 1 (demo.rezident2) and one from floor 2
-- (demo.admin). Sign in as demo.rezident1 and offer to lend the iron to see the handover.
insert into public.loan_requests (dorm_id, floor, requester_id, item, note, created_at) values
  ('d0000000-0000-4000-8000-000000000001', 1, 'a0000000-0000-4000-8000-000000000002',
   'Fier de călcat', 'Pentru o cămașă, îl aduc înapoi în 30 de minute.', now() - interval '20 minutes'),
  ('d0000000-0000-4000-8000-000000000001', 2, 'a0000000-0000-4000-8000-000000000003',
   'Tigaie', null, now() - interval '2 hours');

-- TODO-61: the demo users have accepted the current privacy policy, so the dorm pages work for
-- them on Supabase. demo.nou (room 104, which no test uses) has not: signing in as them shows the consent rule
-- (a booking gives consent_required until they accept). Local only, like every demo user.
insert into auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000008', 'authenticated',
   'authenticated', 'demo.nou@stud.ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', '');

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id = 'a0000000-0000-4000-8000-000000000008';

insert into public.dorm_members (user_id, dorm_room_id) values
  ('a0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000104');

insert into public.consents (user_id, policy_version)
select u.id, public.current_policy_version()
from auth.users u
where u.email like 'demo.%@stud.ubbcluj.ro'
  and u.email <> 'demo.nou@stud.ubbcluj.ro';

-- TODO-47: where the emails about maintenance reports go. The ".test" domain cannot receive
-- email, so a local run never sends to a real person.
insert into public.dorm_admin_contacts (dorm_id, email, name) values
  ('d0000000-0000-4000-8000-000000000001', 'admin.camin@example.test', 'Administratorul căminului demo');

-- TODO-47, local only: calls the Edge Function when a report is created. On a hosted project the
-- same call is a Database Webhook made in the dashboard (Database > Webhooks), with its own URL
-- and secret; it is not in a migration because the URL differs per environment.
-- The secret below is only for local runs and must match WEBHOOK_SECRET in supabase/functions/.env.
-- Whatever goes wrong here must never stop a report from being saved: the error is caught and
-- only reported as a warning (and the email is then simply not sent).
do $do$
begin
  -- pg_net makes the HTTP call. A hosted Supabase project turns it on in the dashboard
  -- (Database > Extensions); locally it is not on by default, so the seed turns it on.
  begin
    create extension if not exists pg_net;
  exception when others then
    raise notice 'could not enable pg_net: %', sqlerrm;
  end;

  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    raise notice 'pg_net not found: the report email webhook is not installed';
    return;
  end if;

  create function public.local_notify_report_email()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
  as $fn$
  begin
    begin
      perform net.http_post(
        url := 'http://host.docker.internal:54321/functions/v1/maintenance-report-email',
        body := jsonb_build_object('type', 'INSERT', 'table', 'maintenance_reports', 'record', to_jsonb(new)),
        headers := '{"Content-Type": "application/json", "x-webhook-secret": "local-dev-secret"}'::jsonb,
        timeout_milliseconds := 5000
      );
    exception when others then
      raise warning 'report email webhook failed: %', sqlerrm;
    end;
    return new;
  end;
  $fn$;

  revoke all on function public.local_notify_report_email() from public, anon, authenticated;

  create trigger maintenance_report_email_webhook
    after insert on public.maintenance_reports
    for each row execute function public.local_notify_report_email();
end
$do$;

-- TODO-57, local only: every 5 minutes pg_cron calls the laundry-reminders Edge Function. On a
-- hosted project the same schedule is made in the dashboard (Integrations > Cron) with the
-- function's own URL and secret; it is not in a migration because the URL differs per environment.
-- If pg_cron or pg_net is not available the seed only says so and everything else keeps working.
do $do$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'could not enable pg_cron: %', sqlerrm;
  end;

  if to_regprocedure('cron.schedule(text,text,text)') is null
     or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    raise notice 'pg_cron or pg_net not found: the laundry reminder schedule is not installed';
    return;
  end if;

  perform cron.schedule(
    'laundry-reminders',
    '*/5 * * * *',
    $job$
    select net.http_post(
      url := 'http://host.docker.internal:54321/functions/v1/laundry-reminders',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json", "x-webhook-secret": "local-dev-secret"}'::jsonb,
      timeout_milliseconds := 5000
    );
    $job$
  );
exception when others then
  raise notice 'laundry reminder schedule not installed: %', sqlerrm;
end
$do$;

-- TODO-68: demo FMI faculty_admin account (local only). The real address comes once the faculty
-- confirms who the administrator is (secretariat / dean's office). Inserting into staff_allowlist
-- first lets on_auth_user_created_staff_role grant the faculty_admin role automatically.
insert into public.staff_allowlist (email, faculty_id, role) values
  ('secretariat.demo@ubbcluj.ro', 'FMI', 'faculty_admin');

insert into auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000009', 'authenticated',
   'authenticated', 'secretariat.demo@ubbcluj.ro', now(), '{"provider":"email","providers":["email"]}',
   '{}', now(), now(), '', '', '', '');

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.id = 'a0000000-0000-4000-8000-000000000009';

-- TODO-69: demo room requests on FMI rooms covering every effective status (pending, approved,
-- rejected, cancelled, and expired = past pending). Local only.
insert into public.room_requests (
  id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason,
  status, decided_by, decided_at, decision_note, student_seen_at, created_at
) values
  (
    'f0000000-0000-4000-8000-000000000001', 'c-510', 'FMI', 'a0000000-0000-4000-8000-000000000001',
    (((now() at time zone 'Europe/Bucharest')::date + 3) + time '16:00') at time zone 'Europe/Bucharest',
    (((now() at time zone 'Europe/Bucharest')::date + 3) + time '18:00') at time zone 'Europe/Bucharest',
    18, 'Pregătire pentru concursul de algoritmică ACM cu echipa de anul 2.',
    'pending', null, null, null, null, now() - interval '3 hours'
  ),
  (
    'f0000000-0000-4000-8000-000000000002', 'c-512', 'FMI', 'a0000000-0000-4000-8000-000000000001',
    (((now() at time zone 'Europe/Bucharest')::date + 4) + time '18:00') at time zone 'Europe/Bucharest',
    (((now() at time zone 'Europe/Bucharest')::date + 4) + time '20:00') at time zone 'Europe/Bucharest',
    15, 'Întâlnire a cercului studențesc de securitate informatică.',
    'approved', 'a0000000-0000-4000-8000-000000000009', now() - interval '2 hours',
    'Aprobat; vă rugăm să lăsați sala în ordine la plecare.', null, now() - interval '1 day'
  ),
  (
    'f0000000-0000-4000-8000-000000000003', 'l-001', 'FMI', 'a0000000-0000-4000-8000-000000000002',
    (((now() at time zone 'Europe/Bucharest')::date + 5) + time '16:00') at time zone 'Europe/Bucharest',
    (((now() at time zone 'Europe/Bucharest')::date + 5) + time '18:00') at time zone 'Europe/Bucharest',
    12, 'Workshop introductiv de Git și Linux pentru bobocii din anul 1.',
    'rejected', 'a0000000-0000-4000-8000-000000000009', now() - interval '1 day',
    'Laboratorul este programat pentru mentenanță în acel interval.', now() - interval '12 hours',
    now() - interval '2 days'
  ),
  (
    'f0000000-0000-4000-8000-000000000004', '2-i', 'FMI', 'a0000000-0000-4000-8000-000000000002',
    (((now() at time zone 'Europe/Bucharest')::date + 6) + time '16:00') at time zone 'Europe/Bucharest',
    (((now() at time zone 'Europe/Bucharest')::date + 6) + time '18:00') at time zone 'Europe/Bucharest',
    40, 'Prezentare demo pentru proiectul colectiv al grupei 213.',
    'cancelled', null, null, null, null, now() - interval '2 days'
  ),
  (
    'f0000000-0000-4000-8000-000000000005', 'gamma', 'FMI', 'a0000000-0000-4000-8000-000000000001',
    (((now() at time zone 'Europe/Bucharest')::date - 2) + time '16:00') at time zone 'Europe/Bucharest',
    (((now() at time zone 'Europe/Bucharest')::date - 2) + time '18:00') at time zone 'Europe/Bucharest',
    35, 'Sesiune de întrebări și recapitulare înainte de colocviu.',
    'pending', null, null, null, null, now() - interval '5 days'
  );

-- TODO-72: where the emails about room requests go. The ".test" domain cannot receive email, so a
-- local run never writes to a real person. The real address comes with OQ (the secretariat or the
-- dean's office of each faculty), added with SQL by whoever runs the project.
insert into public.faculty_admin_contacts (faculty_id, email, name) values
  ('FMI', 'secretariat.fmi@example.test', 'Secretariatul FMI (demo)');

-- TODO-72, local only: calls the room-request-email Edge Function when a request is created and
-- when its status changes. Created after the demo requests above, so seeding them sends nothing.
-- Same idea as the report webhook of TODO-47: on a hosted project the same call is a Database
-- Webhook made in the dashboard (Database > Webhooks, on insert and on update), with its own URL
-- and the same secret as the function's WEBHOOK_SECRET. Whatever goes wrong here must never stop a
-- request or a decision from being saved: the error is caught and only reported as a warning.
do $do$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    raise notice 'pg_net not found: the room request email webhook is not installed';
    return;
  end if;

  create function public.local_notify_room_request_email()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
  as $fn$
  begin
    -- An update that does not change the status (the student marking requests as seen, for
    -- example) sends nothing.
    if tg_op = 'UPDATE' and old.status is not distinct from new.status then
      return new;
    end if;
    begin
      perform net.http_post(
        url := 'http://host.docker.internal:54321/functions/v1/room-request-email',
        body := jsonb_build_object('type', tg_op, 'table', 'room_requests', 'record', to_jsonb(new)),
        headers := '{"Content-Type": "application/json", "x-webhook-secret": "local-dev-secret"}'::jsonb,
        timeout_milliseconds := 5000
      );
    exception when others then
      raise warning 'room request email webhook failed: %', sqlerrm;
    end;
    return new;
  end;
  $fn$;

  revoke all on function public.local_notify_room_request_email() from public, anon, authenticated;

  create trigger room_request_email_webhook
    after insert or update of status on public.room_requests
    for each row execute function public.local_notify_room_request_email();
end
$do$;
