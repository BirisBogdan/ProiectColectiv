-- TODO-42: pgTAP tests for dorms, dorm_rooms, dorm_members, laundry_machines, user_roles, the
-- helper functions and my_roommates(). Uses the demo dorm of seed.sql:
--   demo.rezident1 (a...01) and demo.rezident2 (a...02) in room 101, demo.admin (a...03) in room 204
--   and dorm_admin of the demo dorm.

begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

-- A stranger: signed in, but not a member of any dorm.
insert into auth.users (id, aud, role, email) values
  ('b0000000-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'strain@stud.ubbcluj.ro');

-- RLS is on everywhere ---------------------------------------------------------------------------

select results_eq(
  $$select count(*)::int from pg_class
    where oid in ('public.dorms'::regclass, 'public.dorm_rooms'::regclass, 'public.dorm_members'::regclass,
                  'public.laundry_machines'::regclass, 'public.user_roles'::regclass)
      and relrowsecurity$$,
  array[5],
  'RLS is enabled on all five dorm tables'
);

-- anon sees nothing ----------------------------------------------------------------------------

set local role anon;

select is_empty('select * from public.dorms', 'anon cannot read dorms');
select is_empty('select * from public.dorm_rooms', 'anon cannot read dorm_rooms');
select is_empty('select * from public.laundry_machines', 'anon cannot read laundry_machines');
select is_empty('select * from public.dorm_members', 'anon cannot read dorm_members');
select throws_ok('select public.my_roommates()', '42501', null, 'anon cannot call my_roommates()');

-- A stranger -----------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000009", "role": "authenticated"}';

select results_eq(
  'select slug from public.dorms',
  array['hasdeu-demo'],
  'a signed-in stranger can see which dorms exist'
);
select is_empty('select * from public.dorm_rooms', 'a stranger cannot read the dorm''s rooms');
select is_empty('select * from public.laundry_machines', 'a stranger cannot read the dorm''s machines');
select is_empty('select * from public.dorm_members', 'a stranger sees no memberships');
select is(public.my_dorm_id(), null, 'my_dorm_id() is null for a stranger');
select is(public.my_dorm_room_id(), null, 'my_dorm_room_id() is null for a stranger');
select is(public.is_dorm_member('d0000000-0000-4000-8000-000000000001'), false, 'a stranger is not a member');
select is(public.is_dorm_admin('d0000000-0000-4000-8000-000000000001'), false, 'a stranger is not a dorm_admin');
select is_empty('select * from public.my_roommates()', 'a stranger has no roommates');

-- Nobody joins by writing to dorm_members (only through the invite code, TODO-43)
select throws_ok(
  $$insert into public.dorm_members (user_id, dorm_room_id)
    values ('b0000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000103')$$,
  '42501',
  null,
  'a direct insert into dorm_members is refused'
);
select throws_ok(
  $$insert into public.user_roles (user_id, role, dorm_id)
    values ('b0000000-0000-4000-8000-000000000009', 'dorm_admin', 'd0000000-0000-4000-8000-000000000001')$$,
  '42501',
  null,
  'nobody can give themselves a role'
);

-- A member (demo.rezident1, room 101) -----------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  'select count(*)::int from public.dorm_rooms',
  array[8],
  'a member reads the 8 rooms of their dorm'
);
select results_eq(
  'select label from public.laundry_machines order by label',
  array['Mașina 1, parter', 'Mașina 2, parter', 'Mașina 3, etajul 1', 'Uscătorul, parter'],
  'a member reads the machines of their dorm'
);
select results_eq(
  'select user_id from public.dorm_members',
  $$values ('a0000000-0000-4000-8000-000000000001'::uuid)$$,
  'a member reads only their own membership, not their roommates'''
);
select is(public.my_dorm_id(), 'd0000000-0000-4000-8000-000000000001'::uuid, 'my_dorm_id() is the member''s dorm');
select is(public.my_dorm_room_id(), 'd0000000-0000-4000-8000-000000000101'::uuid, 'my_dorm_room_id() is room 101');
select is(public.is_dorm_member('d0000000-0000-4000-8000-000000000001'), true, 'is_dorm_member() is true for their dorm');
select is(public.is_dorm_admin('d0000000-0000-4000-8000-000000000001'), false, 'a plain member is not a dorm_admin');

select results_eq(
  'select display_name from public.my_roommates()',
  array['demo.rezident2'],
  'my_roommates() returns the active roommate, not the caller'
);
select columns_are(
  'public', 'profiles', array['id', 'display_name', 'created_at'],
  'profiles itself holds no email'
);
select is_empty(
  $$select * from public.my_roommates() where display_name like '%@%'$$,
  'my_roommates() never returns an email'
);
select is(
  pg_get_function_result('public.my_roommates()'::regprocedure),
  'TABLE(display_name text)',
  'my_roommates() returns a single column (display_name)'
);

select throws_ok(
  $$update public.dorm_members set left_at = now()$$,
  '42501',
  null,
  'a member cannot change memberships directly'
);
select throws_ok(
  $$update public.laundry_machines set status = 'out_of_order'$$,
  '42501',
  null,
  'a member cannot change a machine directly'
);

-- The dorm_admin (demo.admin, room 204) ---------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select is(public.is_dorm_admin('d0000000-0000-4000-8000-000000000001'), true, 'is_dorm_admin() is true for the dorm_admin');
select results_eq(
  'select role, dorm_id from public.user_roles',
  $$values ('dorm_admin'::text, 'd0000000-0000-4000-8000-000000000001'::uuid)$$,
  'a user reads their own roles'
);
select is_empty('select * from public.my_roommates()', 'demo.admin has no roommates in room 204');

-- Constraints ------------------------------------------------------------------------------------

set local role postgres;

select throws_ok(
  $$insert into public.dorm_members (user_id, dorm_room_id)
    values ('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000102')$$,
  '23505',
  null,
  'a second active membership for the same person is refused'
);

select throws_ok(
  $$insert into public.user_roles (user_id, role)
    values ('b0000000-0000-4000-8000-000000000009', 'dorm_admin')$$,
  '23514',
  null,
  'a dorm_admin must have a dorm_id'
);

select throws_ok(
  $$insert into public.dorm_rooms (dorm_id, number, floor, capacity)
    values ('d0000000-0000-4000-8000-000000000001', '999', 9, 7)$$,
  '23514',
  null,
  'a room for more than 6 people is refused'
);

-- Leaving: after left_at is set, the person is no longer a member and drops out of roommates.
update public.dorm_members set left_at = now()
where user_id = 'a0000000-0000-4000-8000-000000000002';

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is_empty('select * from public.my_roommates()', 'a roommate who left is no longer listed');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select is_empty('select * from public.dorm_rooms', 'after leaving, the rooms are no longer readable');

select * from finish();

rollback;
