-- TODO-69: pgTAP tests for room_requests table, exclusion constraint, RLS policies,
-- create_room_request validation codes, cancel_my_room_request, my_room_requests (including
-- computed 'expired' status), and mark_my_room_requests_seen.

begin;

create extension if not exists pgtap with schema extensions;

select plan(49);

-- Setup helper dates inside a teaching period so tests work regardless of when they run.
-- Add a teaching period covering now()..now()+60 days so room_has_class always has a real
-- teaching week (c-510 has Monday 08:00-16:00 'all' classes in seed.sql).
insert into public.teaching_periods (start_date, end_date)
values (
  ((now() at time zone 'Europe/Bucharest')::date - 7),
  ((now() at time zone 'Europe/Bucharest')::date + 60)
);

-- Create a clean test student (no seeded requests) and a FSEGA faculty admin.
insert into auth.users (id, aud, role, email) values
  ('69000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'student1.t69@stud.ubbcluj.ro'),
  ('69000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'student2.t69@stud.ubbcluj.ro'),
  ('69000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'fsega.admin.t69@ubbcluj.ro');

insert into public.user_roles (user_id, role, faculty_id) values
  ('69000000-0000-4000-8000-000000000003', 'faculty_admin', 'FSEGA');

-- Pick the next Monday at least 3 days in the future (in Europe/Bucharest), the Tuesday after it,
-- and an odd-week Thursday and even-week Thursday (gamma has an even-only class on Thu 12:00-14:00).
create temporary table t69_dates (
  next_monday date not null,
  next_tuesday date not null,
  odd_thursday date not null,
  even_thursday date not null
) on commit drop;

insert into t69_dates (next_monday, next_tuesday, odd_thursday, even_thursday)
select
  mon.d,
  mon.d + 1,
  odd_thu.d,
  even_thu.d
from (
  select ((now() at time zone 'Europe/Bucharest')::date + g) as d
  from generate_series(3, 9) as g
  where extract(isodow from ((now() at time zone 'Europe/Bucharest')::date + g)) = 1
  limit 1
) mon,
(
  select ((now() at time zone 'Europe/Bucharest')::date + g) as d
  from generate_series(3, 20) as g
  where extract(isodow from ((now() at time zone 'Europe/Bucharest')::date + g)) = 4
    and public.teaching_week((((now() at time zone 'Europe/Bucharest')::date + g) + time '12:00') at time zone 'Europe/Bucharest') % 2 = 1
  limit 1
) odd_thu,
(
  select ((now() at time zone 'Europe/Bucharest')::date + g) as d
  from generate_series(3, 20) as g
  where extract(isodow from ((now() at time zone 'Europe/Bucharest')::date + g)) = 4
    and public.teaching_week((((now() at time zone 'Europe/Bucharest')::date + g) + time '12:00') at time zone 'Europe/Bucharest') % 2 = 0
  limit 1
) even_thu;

grant select on t69_dates to authenticated;

-- 1. RLS enabled and anon blocked ----------------------------------------------------------------

select ok(
  (select relrowsecurity from pg_class where oid = 'public.room_requests'::regclass),
  'RLS is enabled on room_requests'
);

set local role anon;
select throws_ok('select * from public.room_requests', '42501', null, 'anon cannot read room_requests');
select throws_ok('select * from public.my_room_requests()', '42501', null, 'anon cannot call my_room_requests');

-- 2. Direct writes are refused for authenticated users -------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$insert into public.room_requests (room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason)
    values (
      'c-510', 'FMI', '69000000-0000-4000-8000-000000000001',
      now() + interval '3 days', now() + interval '3 days 2 hours',
      10, 'Întâlnire de pregătire pentru concursul studențesc.'
    )$$,
  '42501',
  null,
  'direct insert into room_requests is refused'
);

-- 3. Staff account cannot submit a student request -----------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      'Cerere trimisă din greșeală de contul de secretariat.'
    )$$,
  'P0001',
  'not_student',
  'non-student email is refused with not_student'
);

-- 4. Validation error codes in create_room_request -----------------------------------------------

set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_room_request(
      'nu-exista',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'room_not_found',
  'unknown room raises room_not_found'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      'Prea scurt'
    )$$,
  'P0001',
  'invalid_reason',
  'reason shorter than 20 chars raises invalid_reason'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      repeat(' ', 30)
    )$$,
  'P0001',
  'invalid_reason',
  'whitespace-only reason raises invalid_reason'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      repeat('a', 501)
    )$$,
  'P0001',
  'invalid_reason',
  'reason longer than 500 chars raises invalid_reason'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      0,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'invalid_attendees',
  'zero attendees raises invalid_attendees'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'invalid_time',
  'ends_at equal to starts_at raises invalid_time'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      41,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'over_capacity',
  'attendees above room capacity (40) raises over_capacity'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      now() + interval '12 hours',
      now() + interval '14 hours',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'too_soon',
  'request starting in under 24 hours raises too_soon'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + 35 + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + 35 + time '12:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'too_far',
  'request more than 30 days ahead raises too_far'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '15:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'too_long',
  'request longer than 4 hours raises too_long'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '07:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '09:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'outside_hours',
  'request before 08:00 Bucharest raises outside_hours'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '21:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '23:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'outside_hours',
  'request ending after 22:00 Bucharest raises outside_hours'
);

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '21:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + 1 + time '01:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'outside_hours',
  'overnight request crossing midnight Bucharest raises outside_hours'
);

-- Even-week Thursday 12:00-14:00 in gamma has Analiză matematică ('even' parity only).
select throws_ok(
  $$select * from public.create_room_request(
      'gamma',
      ((select even_thursday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      ((select even_thursday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest',
      20,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'room_has_class',
  'even-week class in gamma blocks an even-week request with room_has_class'
);

-- Same Thursday slot in an odd week is free because the class is even-only.
select is(
  public.room_has_scheduled_class(
    'gamma',
    ((select odd_thursday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
    ((select odd_thursday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest'
  ),
  false,
  'even-only class in gamma does not block the same slot in an odd teaching week'
);

-- Back-to-back right after Monday 14:00-16:00 class in c-510 is free.
select is(
  public.room_has_scheduled_class(
    'c-510',
    ((select next_monday from t69_dates) + time '16:00') at time zone 'Europe/Bucharest',
    ((select next_monday from t69_dates) + time '18:00') at time zone 'Europe/Bucharest'
  ),
  false,
  'slot starting right when a class ends is not blocked by room_has_scheduled_class'
);

-- Monday 10:00-12:00 in c-510 has Baze de date ('all' parity) in seed.sql.
select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_monday from t69_dates) + time '11:00') at time zone 'Europe/Bucharest',
      ((select next_monday from t69_dates) + time '13:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'room_has_class',
  'request overlapping a scheduled class raises room_has_class'
);

-- Seed an approved request on c-510 Tuesday 10:00-12:00 from student2; student1 gets room_taken.
reset role;
insert into public.room_requests (
  id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason,
  status, decided_by, decided_at, decision_note
) values (
  '69000000-0000-4000-8000-000000000100',
  'c-510', 'FMI', '69000000-0000-4000-8000-000000000002',
  ((select next_tuesday from t69_dates) + time '10:00') at time zone 'Europe/Bucharest',
  ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
  15, 'Întâlnire aprobată pentru echipa de robotică studențească.',
  'approved', 'a0000000-0000-4000-8000-000000000009', now() - interval '1 hour', 'Aprobat.'
);

-- Exclusion constraint itself refuses a second overlapping approved row even for postgres.
select throws_ok(
  $$insert into public.room_requests (
      room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason, status
    ) values (
      'c-510', 'FMI', '69000000-0000-4000-8000-000000000001',
      ((select next_tuesday from t69_dates) + time '11:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '13:00') at time zone 'Europe/Bucharest',
      10, 'A doua cerere aprobată pe același interval, trebuie refuzată.',
      'approved'
    )$$,
  '23P01',
  null,
  'GiST exclusion constraint refuses two overlapping approved requests on the same room'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '11:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '13:00') at time zone 'Europe/Bucharest',
      10,
      'Pregătire pentru olimpiada de informatică universitară.'
    )$$,
  'P0001',
  'room_taken',
  'request overlapping an approved request raises room_taken'
);

-- 5. Valid creation, 3-pending limit, and my_room_requests ---------------------------------------

select results_eq(
  $$select status, effective_status, room_code, faculty_id from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest',
      20,
      'Pregătire pentru concursul de algoritmică ACM, grupa 211.'
    )$$,
  $$values ('pending'::text, 'pending'::text, 'C510'::text, 'FMI'::text)$$,
  'valid request right after an approved slot succeeds as pending'
);

select lives_ok(
  $$select * from public.create_room_request(
      'c-512',
      ((select next_tuesday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '16:00') at time zone 'Europe/Bucharest',
      12,
      'Sesiune de pregătire pentru proiectul colectiv de semestru.'
    )$$,
  'second pending request succeeds'
);

select lives_ok(
  $$select * from public.create_room_request(
      'l-001',
      ((select next_tuesday from t69_dates) + time '16:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '18:00') at time zone 'Europe/Bucharest',
      8,
      'Repetiție pentru prezentarea proiectului la materia baze de date.'
    )$$,
  'third pending request succeeds'
);

select throws_ok(
  $$select * from public.create_room_request(
      'gamma',
      ((select next_tuesday from t69_dates) + time '16:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '18:00') at time zone 'Europe/Bucharest',
      30,
      'A patra cerere activă în așteptare trebuie refuzată de limită.'
    )$$,
  'P0001',
  'too_many_pending',
  'fourth active pending request raises too_many_pending'
);

-- 6. RLS visibility: students see only their own; faculty admins see only their faculty ----------

set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  'select count(*)::int from public.room_requests',
  array[1],
  'student2 sees only their own request, not student1''s'
);

-- FMI admin sees FMI requests (student1's 3 + student2's 1 + seeded FMI requests) and no FSEGA ones.
reset role;
insert into public.room_requests (
  id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason
) values (
  '69000000-0000-4000-8000-000000000200',
  's-10', 'FSEGA', '69000000-0000-4000-8000-000000000002',
  ((select next_tuesday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest',
  ((select next_tuesday from t69_dates) + time '16:00') at time zone 'Europe/Bucharest',
  10, 'Cerere pe o sală FSEGA pentru testarea izolării pe facultăți.'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';

select ok(
  exists (
    select 1 from public.room_requests
    where requested_by = '69000000-0000-4000-8000-000000000001'
  ),
  'FMI faculty_admin reads FMI requests'
);

select is_empty(
  $$select 1 from public.room_requests where faculty_id = 'FSEGA'$$,
  'FMI faculty_admin cannot read FSEGA requests'
);

set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  'select id from public.room_requests',
  $$values ('69000000-0000-4000-8000-000000000200'::uuid)$$,
  'FSEGA faculty_admin reads only FSEGA requests'
);

-- 7. Expired status computed on read + cancellation rules + mark_my_room_requests_seen -----------

reset role;
insert into public.room_requests (
  id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason, status
) values (
  '69000000-0000-4000-8000-000000000300',
  'c-510', 'FMI', '69000000-0000-4000-8000-000000000002',
  now() - interval '3 hours',
  now() - interval '1 hour',
  10, 'Cerere veche rămasă pending, trebuie citită ca expired.',
  'pending'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  $$select status, effective_status from public.my_room_requests()
    where id = '69000000-0000-4000-8000-000000000300'$$,
  $$values ('pending'::text, 'expired'::text)$$,
  'past pending request appears with effective_status = expired'
);

select throws_ok(
  $$select public.cancel_my_room_request('69000000-0000-4000-8000-000000000300')$$,
  'P0001',
  'already_started',
  'cancelling a request after starts_at raises already_started'
);

-- student2 marks their decided (approved) request as seen.
select lives_ok(
  'select public.mark_my_room_requests_seen()',
  'mark_my_room_requests_seen succeeds'
);

select ok(
  (select student_seen_at is not null from public.my_room_requests()
   where id = '69000000-0000-4000-8000-000000000100'),
  'decided request gets student_seen_at set'
);

-- student2 cancels their own future approved request.
select lives_ok(
  $$select public.cancel_my_room_request('69000000-0000-4000-8000-000000000100')$$,
  'student can cancel their own future approved request'
);

select results_eq(
  $$select status from public.my_room_requests() where id = '69000000-0000-4000-8000-000000000100'$$,
  array['cancelled'::text],
  'cancelled request now has status = cancelled'
);

-- Cancelling an already cancelled request raises invalid_status.
select throws_ok(
  $$select public.cancel_my_room_request('69000000-0000-4000-8000-000000000100')$$,
  'P0001',
  'invalid_status',
  'cancelling an already cancelled request raises invalid_status'
);

-- mark_my_room_requests_seen leaves undecided pending requests with student_seen_at = null.
select is(
  (select student_seen_at from public.my_room_requests()
   where id = '69000000-0000-4000-8000-000000000200'),
  null,
  'mark_my_room_requests_seen does not mark pending requests as seen'
);

-- Student2 cannot directly update or delete their own row in room_requests.
select throws_ok(
  $$update public.room_requests set status = 'approved' where id = '69000000-0000-4000-8000-000000000200'$$,
  '42501',
  null,
  'student cannot update room_requests directly'
);

select throws_ok(
  $$delete from public.room_requests where id = '69000000-0000-4000-8000-000000000200'$$,
  '42501',
  null,
  'student cannot delete room_requests directly'
);

-- Student2 cannot cancel another student's request (seeded demo.rezident1 pending request).
select throws_ok(
  $$select public.cancel_my_room_request('f0000000-0000-4000-8000-000000000001')$$,
  'P0001',
  'not_found',
  'student cannot cancel someone else''s request'
);

-- Pending requests MAY overlap: student2 requests c-510 Tuesday 12:00-14:00 (where student1 is pending).
-- Also proves student2's expired pending request (0300) does not count toward the 3-pending limit
-- and that exact 4-hour 08:00-12:00 boundary works after cancelling the approved request.
select lives_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '14:00') at time zone 'Europe/Bucharest',
      10,
      'Cerere pending suprapusă cu cea a studentului 1; decide adminul.'
    )$$,
  'two pending requests may overlap on the same room and interval'
);

select lives_ok(
  $$select * from public.create_room_request(
      'c-510',
      ((select next_tuesday from t69_dates) + time '08:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '12:00') at time zone 'Europe/Bucharest',
      10,
      'Interval exact 08:00-12:00 (4 ore) după anularea cererii aprobate.'
    )$$,
  'cancelling an approved request frees the slot and 08:00-12:00 (exact 4h) succeeds'
);

-- Rooms with null capacity (unchecked real catalog, TODO-28) do not falsely trigger over_capacity.
reset role;
insert into public.rooms (id, building_id, code, floor, capacity, has_outlets, has_projector) values
  ('t69-null-cap', 'fmi-central', 'T69NC', null, null, false, false);

set local role authenticated;
set local request.jwt.claims = '{"sub": "69000000-0000-4000-8000-000000000002", "role": "authenticated"}';

-- Student2 has 1 expired (0300) + 3 active pending (0200, 12:00-14:00, 08:00-12:00) -> 4th is refused.
select throws_ok(
  $$select * from public.create_room_request(
      't69-null-cap',
      ((select next_tuesday from t69_dates) + time '18:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '22:00') at time zone 'Europe/Bucharest',
      50,
      'A patra cerere activă (cu una expirată existentă) trebuie refuzată.'
    )$$,
  'P0001',
  'too_many_pending',
  'student2 reaches the 3 active pending limit (expired pending does not block earlier ones)'
);

-- Cancel one pending request so student2 can test the 18:00-22:00 boundary on a null-capacity room.
select lives_ok(
  $$select public.cancel_my_room_request('69000000-0000-4000-8000-000000000200')$$,
  'cancelling a pending request succeeds'
);

select lives_ok(
  $$select * from public.create_room_request(
      't69-null-cap',
      ((select next_tuesday from t69_dates) + time '18:00') at time zone 'Europe/Bucharest',
      ((select next_tuesday from t69_dates) + time '22:00') at time zone 'Europe/Bucharest',
      50,
      'Interval 18:00-22:00 pe o sală cu capacitatea necunoscută (null).'
    )$$,
  '18:00-22:00 boundary and null room capacity both succeed'
);

-- FMI faculty_admin also cannot update room_requests directly (must use TODO-70 functions).
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';

select throws_ok(
  $$update public.room_requests set status = 'approved' where faculty_id = 'FMI'$$,
  '42501',
  null,
  'faculty_admin cannot update room_requests directly'
);

select * from finish();

rollback;
