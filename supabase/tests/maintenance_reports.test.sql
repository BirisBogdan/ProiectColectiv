-- TODO-46: pgTAP tests for maintenance_reports, its functions and the maintenance-photos bucket.
-- Uses the demo dorm of seed.sql: demo.rezident1/2 (a...01/02) in room 101, demo.admin (a...03)
-- the dorm_admin.

begin;

create extension if not exists pgtap with schema extensions;

select plan(40);

insert into auth.users (id, aud, role, email) values
  ('c4600000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.46@stud.ubbcluj.ro');

-- Schema and bucket ---------------------------------------------------------------------------

select has_table('public', 'maintenance_reports', 'maintenance_reports exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.maintenance_reports'::regclass$$,
  array[true],
  'RLS is enabled on maintenance_reports'
);
select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'maintenance-photos'$$,
  $$values (false, 5242880::bigint, array['image/jpeg', 'image/png', 'image/webp'])$$,
  'the bucket is private, 5 MB, JPEG / PNG / WebP'
);

-- A resident files reports ----------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temporary table in_room on commit drop as
select * from public.create_maintenance_report('plumbing', '  Curge robinetul de la chiuvetă.  ', 'ignorat', true);

select results_eq(
  'select category, description, location, room_number, photo_path, status from in_room',
  $$values ('plumbing'::text, 'Curge robinetul de la chiuvetă.'::text, null::text, '101'::text, null::text, 'sent'::text)$$,
  'a report about my room: room 101, status sent, trimmed, no location'
);

create temporary table common on commit drop as
select * from public.create_maintenance_report('electrical', 'Nu merge lumina pe hol.', 'Holul de la etajul 1', false);

select results_eq(
  'select location, room_number from common',
  $$values ('Holul de la etajul 1'::text, null::text)$$,
  'a report about a common space keeps the location and has no room'
);

select lives_ok(
  $$select * from public.create_maintenance_report('plumbing', 'Prea scurt', null, true)$$,
  'exactly 10 characters is enough'
);
select throws_ok(
  $$select * from public.create_maintenance_report('plumbing', 'Scurt', null, true)$$,
  'P0001', 'invalid', 'a description under 10 characters: invalid'
);
select throws_ok(
  $$select * from public.create_maintenance_report('zgomot', 'Vecinii fac zgomot noaptea.', null, true)$$,
  'P0001', 'invalid', 'an unknown category: invalid'
);
select throws_ok(
  $$select * from public.create_maintenance_report('other', 'Ceva nu merge deloc.', repeat('x', 201), false)$$,
  'P0001', 'invalid', 'a location over 200 characters: invalid'
);
select results_eq(
  'select count(*)::int from public.maintenance_reports',
  array[3],
  'the author reads their own reports'
);
select throws_ok(
  $$insert into public.maintenance_reports (dorm_id, user_id, category, description)
    values ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'other', 'Scris direct in tabel.')$$,
  '42501', null, 'nobody writes maintenance_reports directly'
);

-- Others ---------------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select is_empty('select * from public.maintenance_reports', 'a roommate does not see someone else''s reports');
select throws_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'in_progress'),
  'P0001', 'not_dorm_admin', 'a student cannot change a report''s status'
);

set local request.jwt.claims = '{"sub": "c4600000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_maintenance_report('other', 'Nu locuiesc aici dar raportez.', null, true)$$,
  'P0001', 'not_member', 'someone without a room cannot file a report'
);
select is_empty('select * from public.maintenance_reports', 'a stranger sees no reports');

-- The dorm_admin -------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  'select count(*)::int from public.maintenance_reports',
  array[3],
  'the dorm_admin sees every report of their dorm'
);
-- TODO-59: a null status used to slip past the transition check (null in (...) is null, and
-- IF treats not null as false, CLAUDE.md §3.8) and fail on the not-null constraint instead.
select throws_ok(
  format('select public.set_report_status(%L, null)', (select id from in_room)),
  'P0001', 'invalid_transition', 'a null status is refused as invalid_transition'
);
select throws_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'closed'),
  'P0001', 'invalid_transition', 'an unknown status is refused as invalid_transition'
);
select lives_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'in_progress'),
  'sent -> in_progress'
);
select lives_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'resolved'),
  'in_progress -> resolved'
);
select throws_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'sent'),
  'P0001', 'invalid_transition', 'resolved -> sent is refused'
);
select throws_ok(
  format('select public.set_report_status(%L, %L)', (select id from in_room), 'in_progress'),
  'P0001', 'invalid_transition', 'resolved -> in_progress is refused'
);
select lives_ok(
  format('select public.set_report_status(%L, %L)', (select id from common), 'resolved'),
  'sent -> resolved directly'
);
select throws_ok(
  $$select public.set_report_status('00000000-0000-4000-8000-000000000000', 'resolved')$$,
  'P0001', 'not_found', 'an unknown report: not_found'
);

-- The author sees the change --------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  format('select status, resolved_at is not null from public.maintenance_reports where id = %L', (select id from in_room)),
  $$values ('resolved'::text, true)$$,
  'the author sees the new status, with resolved_at'
);

-- The photo --------------------------------------------------------------------------------------------

select lives_ok(
  format(
    $$insert into storage.objects (bucket_id, name) values ('maintenance-photos', %L)$$,
    'd0000000-0000-4000-8000-000000000001/' || (select id from in_room) || '.jpg'
  ),
  'the author uploads the photo of their report, at {dorm_id}/{report_id}.jpg'
);
select throws_ok(
  format(
    $$insert into storage.objects (bucket_id, name) values ('maintenance-photos', %L)$$,
    'd0000000-0000-4000-8000-000000000001/altceva.jpg'
  ),
  '42501', null, 'any other path is refused'
);
select throws_ok(
  format('select public.attach_report_photo(%L, %L)', (select id from in_room), 'alt/drum.jpg'),
  'P0001', 'invalid_path', 'attaching a path that is not the report''s: invalid_path'
);
select throws_ok(
  format(
    'select public.attach_report_photo(%L, %L)',
    (select id from common),
    'd0000000-0000-4000-8000-000000000001/' || (select id from common) || '.jpg'
  ),
  'P0001', 'photo_missing', 'attaching before the upload: photo_missing'
);
select lives_ok(
  format(
    'select public.attach_report_photo(%L, %L)',
    (select id from in_room),
    'd0000000-0000-4000-8000-000000000001/' || (select id from in_room) || '.jpg'
  ),
  'attaching after the upload works'
);
select results_eq(
  format('select photo_path from public.maintenance_reports where id = %L', (select id from in_room)),
  format($$values (%L::text)$$, 'd0000000-0000-4000-8000-000000000001/' || (select id from in_room) || '.jpg'),
  'the report now has its photo_path'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  format(
    $$insert into storage.objects (bucket_id, name) values ('maintenance-photos', %L)$$,
    'd0000000-0000-4000-8000-000000000001/' || (select id from common) || '.jpg'
  ),
  '42501', null, 'someone else cannot upload a photo for my report'
);
select is_empty(
  $$select * from storage.objects where bucket_id = 'maintenance-photos'$$,
  'a roommate cannot see the photo'
);
select throws_ok(
  format(
    'select public.attach_report_photo(%L, %L)',
    (select id from in_room),
    'd0000000-0000-4000-8000-000000000001/' || (select id from in_room) || '.jpg'
  ),
  'P0001', 'not_found', 'someone else cannot attach to my report'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  $$select count(*)::int from storage.objects where bucket_id = 'maintenance-photos'$$,
  array[1],
  'the dorm_admin can see the photo'
);

-- 5 reports in 24 hours ---------------------------------------------------------------------------------

set local role postgres;
insert into public.maintenance_reports (dorm_id, dorm_room_id, user_id, category, description, created_at)
select 'd0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000001', 'other', 'Raport mai vechi de test.', now() - interval '1 hour'
from generate_series(1, 3);
insert into public.maintenance_reports (dorm_id, dorm_room_id, user_id, category, description, created_at)
select 'd0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000002', 'other', 'Raport de acum doua zile.', now() - interval '25 hours'
from generate_series(1, 5);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_maintenance_report('other', 'Al saselea raport azi.', null, true)$$,
  'P0001', 'too_many_reports', 'a sixth report within 24 hours: too_many_reports'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok(
  $$select * from public.create_maintenance_report('other', 'Rapoartele vechi nu se numara.', null, true)$$,
  'reports older than 24 hours do not count'
);

-- anon -------------------------------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{}';

select throws_ok('select * from public.maintenance_reports', '42501', null, 'anon cannot read reports');
select throws_ok(
  $$select * from public.create_maintenance_report('other', 'Raport fara cont deloc.', null, true)$$,
  '42501', null, 'anon cannot file a report'
);
select is_empty(
  $$select * from storage.objects where bucket_id = 'maintenance-photos'$$,
  'anon cannot see report photos'
);

select * from finish();

rollback;
