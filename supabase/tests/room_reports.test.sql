-- TODO-36: pgTAP tests for room_reports, report_room_problem and room_recent_reports.
-- now() is fixed inside a transaction, so the time-based tests insert rows with created_at
-- in the past instead of waiting.

begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

insert into auth.users (id, aud, role, email) values
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'ana@stud.ubbcluj.ro'),
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'dan@stud.ubbcluj.ro');

-- Schema ------------------------------------------------------------------------------

select has_table('public', 'room_reports', 'room_reports exists');

select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.room_reports'::regclass$$,
  array[true],
  'RLS is enabled on room_reports'
);

select columns_are(
  'public',
  'room_recent_reports',
  array['room_id', 'kind', 'report_count'],
  'room_recent_reports exposes only room_id, kind and report_count, never user_id or the note'
);

select throws_ok(
  $$insert into public.room_reports (room_id, kind) values ('c-510', 'zgomot')$$,
  '23514',
  null,
  'an unknown kind is rejected by the table'
);

select throws_ok(
  $$insert into public.room_reports (room_id, kind, note) values ('c-510', 'other', repeat('x', 501))$$,
  '23514',
  null,
  'a note over 500 characters is rejected by the table'
);

select throws_ok(
  $$insert into public.room_reports (room_id, kind) values ('nu-exista', 'other')$$,
  '23503',
  null,
  'a report for an unknown room is rejected by the foreign key'
);

-- report_room_problem as anon (POST /api/rooms/[id]/reports) ----------------------------

set local role anon;

select ok(
  public.report_room_problem('c-510', 'projector', 'Nu merge proiectorul') is not null,
  'report_room_problem returns the id of the new report'
);

select throws_ok(
  $$select public.report_room_problem('nu-exista', 'projector')$$,
  'P0002',
  'Room not found',
  'an unknown room is refused (404 in the API)'
);

select throws_ok(
  $$select public.report_room_problem('c-512', 'zgomot')$$,
  '22023',
  'Invalid report',
  'an unknown kind is refused (400 in the API)'
);

select throws_ok(
  $$select public.report_room_problem('c-512', 'other', repeat('x', 501))$$,
  '22023',
  'Invalid report',
  'a note over 500 characters is refused (400 in the API)'
);

select throws_ok(
  $$select public.report_room_problem('c-510', 'projector')$$,
  'PT429',
  'Too many reports',
  'the same kind for the same room within 30 minutes is refused (429 in the API)'
);

select lives_ok(
  $$select public.report_room_problem('c-510', 'outlets', '   ')$$,
  'another kind for the same room is fine'
);

select lives_ok(
  $$select public.report_room_problem('c-512', 'projector')$$,
  'the same kind for another room is fine'
);

select is_empty(
  'select * from public.room_reports',
  'anon cannot read room_reports directly'
);

select throws_ok(
  $$insert into public.room_reports (room_id, kind) values ('c-510', 'other')$$,
  '42501',
  null,
  'anon cannot insert into room_reports directly'
);

select throws_ok(
  $$update public.room_reports set resolved_at = now()$$,
  '42501',
  null,
  'anon cannot update room_reports directly'
);

select throws_ok(
  $$delete from public.room_reports$$,
  '42501',
  null,
  'anon cannot delete from room_reports directly'
);

select throws_ok(
  'select * from public.room_recent_reports',
  '42501',
  null,
  'anon cannot read room_recent_reports'
);

-- What was stored, and the 30 minute window --------------------------------------------

set local role postgres;

select results_eq(
  $$select note from public.room_reports where room_id = 'c-510' and kind = 'outlets'$$,
  $$values (null::text)$$,
  'a note with only spaces is stored as null'
);

select results_eq(
  $$select note from public.room_reports where room_id = 'c-510' and kind = 'projector'$$,
  $$values ('Nu merge proiectorul'::text)$$,
  'the note is stored'
);

insert into public.room_reports (room_id, kind, created_at) values
  ('c-512', 'wrong_schedule', now() - interval '31 minutes'),
  ('c-512', 'occupied', now() - interval '29 minutes');

set local role anon;

select lives_ok(
  $$select public.report_room_problem('c-512', 'wrong_schedule')$$,
  'a report older than 30 minutes does not block a new one'
);

select throws_ok(
  $$select public.report_room_problem('c-512', 'occupied')$$,
  'PT429',
  'Too many reports',
  'a report 29 minutes old still blocks a new one'
);

-- Signed-in users: the limit is per person -----------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select lives_ok(
  $$select public.report_room_problem('c-510', 'projector', 'Si la mine')$$,
  'an anonymous report of this kind does not block a signed-in person'
);

select throws_ok(
  $$select public.report_room_problem('c-510', 'projector')$$,
  'PT429',
  'Too many reports',
  'the same person cannot send the same kind twice in 30 minutes'
);

select results_eq(
  $$select count(*)::int from public.room_reports$$,
  array[1],
  'a signed-in user reads only their own reports'
);

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select lives_ok(
  $$select public.report_room_problem('c-510', 'projector')$$,
  'another person can send the same kind for the same room'
);

set local role postgres;
set local request.jwt.claims = '{}';

select results_eq(
  $$select user_id from public.room_reports where note = 'Si la mine'$$,
  $$values ('11111111-1111-1111-1111-111111111111'::uuid)$$,
  'the report of a signed-in user keeps their id'
);

-- room_recent_reports: windows and resolved reports --------------------------------------

delete from public.room_reports;

insert into public.room_reports (room_id, kind, created_at, resolved_at) values
  ('c-510', 'occupied', now(), null),
  ('c-510', 'occupied', now() - interval '3 hours', null),
  ('c-510', 'projector', now() - interval '10 days', null),
  ('c-510', 'projector', now() - interval '15 days', null),
  ('c-510', 'outlets', now() - interval '1 hour', now()),
  ('c-512', 'other', now(), null),
  ('c-512', 'other', now(), null);

set local role authenticated;

select results_eq(
  $$select room_id, kind, report_count from public.room_recent_reports order by room_id, kind$$,
  $$values ('c-510'::text, 'occupied'::text, 1), ('c-510', 'projector', 1), ('c-512', 'other', 2)$$,
  'occupied counts for 2 hours, the other kinds for 14 days, resolved reports not at all'
);

set local role postgres;

select ok(
  has_function_privilege('anon', 'public.report_room_problem(text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.report_room_problem(text, text, text)', 'execute'),
  'anon and authenticated can call report_room_problem'
);

select * from finish();

rollback;
