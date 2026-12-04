-- TODO-48: pgTAP tests for announcements and its functions. Uses the demo dorm of seed.sql:
-- demo.rezident1/2 (a...01/02) in room 101 (floor 1), demo.admin (a...03) in room 204 (floor 2)
-- and dorm_admin, plus the 3 demo announcements.

begin;

create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, aud, role, email) values
  ('c4800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.48@stud.ubbcluj.ro');

-- Hidden ones: expired, deleted, and one for floor 2.
insert into public.announcements (dorm_id, floor, author_id, category, title, created_at, expires_at, deleted_at) values
  ('d0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000002', 'other', 'Expirat deja', now() - interval '3 days', now() - interval '1 minute', null),
  ('d0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000002', 'other', 'Sters deja', now() - interval '1 hour', now() + interval '1 day', now()),
  ('d0000000-0000-4000-8000-000000000001', 2, 'a0000000-0000-4000-8000-000000000003', 'event', 'Petrecere la etajul 2', now() - interval '3 hours', now() + interval '1 day', null);

-- Schema --------------------------------------------------------------------------------------

select has_table('public', 'announcements', 'announcements exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.announcements'::regclass$$,
  array[true],
  'RLS is enabled on announcements'
);
select has_column('public', 'announcements', 'source', 'source exists, for the WhatsApp sync (TODO-58)');
select has_column('public', 'announcements', 'external_id', 'external_id exists, for the WhatsApp sync (TODO-58)');
select throws_ok(
  $$insert into public.announcements (dorm_id, author_id, category, title, expires_at)
    values ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'other', 'Prea lung', now() + interval '31 days')$$,
  '23514', null, 'an announcement cannot last more than 30 days'
);

-- Reading -----------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  'select title from public.dorm_announcements(false)',
  $$values ('Oprirea apei calde joi, 08:00-14:00'::text), ('Am găsit o cheie la spălătorie'), ('Liniște după 22:00, vă rog'), ('Petrecere la etajul 2')$$,
  'the official one first, then the newest; expired and deleted ones are hidden'
);
select results_eq(
  'select title from public.dorm_announcements(true)',
  $$values ('Oprirea apei calde joi, 08:00-14:00'::text), ('Am găsit o cheie la spălătorie'), ('Liniște după 22:00, vă rog')$$,
  'floor only: my floor (1) and the whole dorm, not floor 2'
);
select results_eq(
  $$select author_name, can_delete from public.dorm_announcements(false) where title = 'Liniște după 22:00, vă rog'$$,
  $$values ('demo.rezident1'::text, true)$$,
  'the author appears by display name; the author can delete their own'
);
select results_eq(
  $$select can_delete from public.dorm_announcements(false) where title = 'Am găsit o cheie la spălătorie'$$,
  array[false],
  'a resident cannot delete someone else''s announcement'
);
select ok(
  pg_get_function_result('public.dorm_announcements(boolean)'::regprocedure) not like '%author_id%'
    and pg_get_function_result('public.dorm_announcements(boolean)'::regprocedure) not like '%email%',
  'dorm_announcements returns no author_id and no email'
);

-- Posting ----------------------------------------------------------------------------------------

create temporary table posted on commit drop as
select * from public.post_announcement('noise', '  Bormașină sâmbătă  ', 'Doar dimineața.', false, 1, false);

select results_eq(
  'select floor, title, is_official, author_name, expires_at - created_at from posted',
  $$values (1, 'Bormașină sâmbătă'::text, false, 'demo.rezident1'::text, interval '1 day')$$,
  'a resident posts for their own floor (1), for 1 day'
);
select results_eq(
  'select title from public.dorm_announcements(true) limit 2',
  $$values ('Oprirea apei calde joi, 08:00-14:00'::text), ('Bormașină sâmbătă')$$,
  'the new one comes first after the official ones'
);
select throws_ok(
  $$select * from public.post_announcement('water', 'Fals anunț oficial', '', true, 7, true)$$,
  'P0001', 'not_dorm_admin', 'a student cannot post an official announcement'
);
select throws_ok(
  $$select * from public.post_announcement('zgomot', 'Titlu bun', '', true, 7, false)$$,
  'P0001', 'invalid', 'an unknown category: invalid'
);
select throws_ok(
  $$select * from public.post_announcement('noise', 'Ab', '', true, 7, false)$$,
  'P0001', 'invalid', 'a title under 3 characters: invalid'
);
select throws_ok(
  $$select * from public.post_announcement('noise', 'Titlu bun', repeat('x', 1001), true, 7, false)$$,
  'P0001', 'invalid', 'a body over 1000 characters: invalid'
);
select throws_ok(
  $$select * from public.post_announcement('noise', 'Titlu bun', '', true, 31, false)$$,
  'P0001', 'invalid', 'more than 30 days: invalid'
);
select lives_ok(
  $$select * from public.post_announcement('event', 'Al doilea anunț azi', '', true, 3, false)$$,
  'a second announcement today'
);
select throws_ok(
  $$select * from public.post_announcement('event', 'Al treilea anunț azi', '', true, 3, false)$$,
  'P0001', 'too_many_announcements',
  'the third one in 24 hours is refused (the seeded one from an hour ago counts)'
);
select throws_ok(
  $$insert into public.announcements (dorm_id, author_id, category, title)
    values ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'other', 'Direct')$$,
  '42501', null, 'nobody writes announcements directly'
);

-- Deleting -----------------------------------------------------------------------------------------

select throws_ok(
  $$select public.delete_announcement((select id from public.announcements where title = 'Am găsit o cheie la spălătorie'))$$,
  'P0001', 'not_allowed', 'a resident cannot delete someone else''s'
);
select lives_ok(
  format('select public.delete_announcement(%L)', (select id from posted)),
  'the author deletes their own'
);
select is_empty(
  format('select 1 from public.dorm_announcements(false) where id = %L', (select id from posted)),
  'a deleted announcement no longer shows'
);
select throws_ok(
  format('select public.delete_announcement(%L)', (select id from posted)),
  'P0001', 'not_found', 'deleting twice: not_found'
);

-- The dorm_admin ------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  'select is_official, floor from public.post_announcement(''electricity'', ''Pana de curent planificată'', '''', true, 7, true)',
  $$values (true, null::int)$$,
  'the dorm_admin posts an official announcement for the whole dorm'
);
select lives_ok(
  $$select public.delete_announcement((select id from public.announcements where title = 'Am găsit o cheie la spălătorie'))$$,
  'the dorm_admin deletes someone else''s announcement'
);

-- Strangers and anon -----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "c4800000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok('select * from public.dorm_announcements(false)', 'P0001', 'not_member', 'a stranger cannot list them');
select is_empty('select * from public.announcements', 'a stranger reads no announcements');
select throws_ok(
  $$select * from public.post_announcement('noise', 'Din afara caminului', '', true, 1, false)$$,
  'P0001', 'not_member', 'a stranger cannot post'
);

set local role anon;
set local request.jwt.claims = '{}';

select throws_ok('select * from public.dorm_announcements(false)', '42501', null, 'anon cannot list them');
select throws_ok('select * from public.announcements', '42501', null, 'anon cannot read announcements');

select * from finish();

rollback;
