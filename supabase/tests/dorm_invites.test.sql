-- TODO-43: pgTAP tests for dorm_invites, create/redeem/revoke_dorm_invite and leave_dorm_room().
-- Uses the demo dorm of seed.sql: demo.rezident1/2 (a...01/02) in room 101 (4 places),
-- demo.admin (a...03) in room 204 and dorm_admin, demo.nou (a...04) without a room, and the
-- demo code DEMO2026 for room 102.

begin;

create extension if not exists pgtap with schema extensions;

select plan(40);

insert into auth.users (id, aud, role, email) values
  ('c4300000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.43@stud.ubbcluj.ro'),
  ('c4300000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'unu.43@stud.ubbcluj.ro'),
  ('c4300000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'doi.43@stud.ubbcluj.ro'),
  ('c4300000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'trei.43@stud.ubbcluj.ro');

-- Invites made by hand for the error cases (as the owner, past the functions).
insert into public.dorm_invites (dorm_room_id, code, created_by, expires_at, max_uses, uses) values
  ('d0000000-0000-4000-8000-000000000104', 'EXPIRAT1', 'a0000000-0000-4000-8000-000000000003', now() - interval '1 minute', 3, 0),
  ('d0000000-0000-4000-8000-000000000104', 'FOLOSIT1', 'a0000000-0000-4000-8000-000000000003', now() + interval '1 day', 1, 1),
  -- Room 103 has 2 places; this code would let 3 people in, the room must still refuse the third.
  ('d0000000-0000-4000-8000-000000000103', 'PLIN1234', 'a0000000-0000-4000-8000-000000000003', now() + interval '1 day', 3, 0);

-- Schema ---------------------------------------------------------------------------------------

select has_table('public', 'dorm_invites', 'dorm_invites exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.dorm_invites'::regclass$$,
  array[true],
  'RLS is enabled on dorm_invites'
);

-- A member creates a code for their own room ---------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temporary table made_by_member on commit drop as
select * from public.create_dorm_invite();

select ok(
  (select code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' from made_by_member),
  'a generated code has 8 characters and none of 0/O/1/I/L'
);
select is(
  (select max_uses from made_by_member), 2,
  'max_uses is the number of free places (room 101: 4 places, 2 members)'
);
select is(
  (select uses from made_by_member), 0,
  'a new code has not been used'
);
select ok(
  (select expires_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' + interval '1 minute' from made_by_member),
  'a code expires after 7 days'
);
select throws_ok(
  $$select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000102')$$,
  'P0001', 'not_member',
  'a member cannot create a code for another room'
);
select results_eq(
  $$select count(*)::int from public.dorm_invites$$,
  array[1],
  'a member reads only the codes they created'
);
select throws_ok(
  $$insert into public.dorm_invites (dorm_room_id, code, created_by, max_uses)
    values ('d0000000-0000-4000-8000-000000000101', 'ABCDEFGH', 'a0000000-0000-4000-8000-000000000001', 1)$$,
  '42501', null,
  'nobody writes dorm_invites directly'
);

-- The dorm_admin creates codes for any room of the dorm ------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

create temporary table made_by_admin on commit drop as
select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000201');

select is(
  (select max_uses from made_by_admin), 3,
  'the dorm_admin creates a code for an empty room (201, 3 places)'
);
select ok(
  (select count(*) from public.dorm_invites) >= 6,
  'the dorm_admin reads every code of their dorm, also the ones members made'
);

-- A stranger --------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_dorm_invite()$$,
  'P0001', 'not_member',
  'someone without a room cannot create a code'
);
select throws_ok(
  $$select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000101')$$,
  'P0001', 'not_member',
  'a stranger cannot create a code for a room of the dorm'
);
select is_empty('select * from public.dorm_invites', 'a stranger reads no codes');

-- Redeeming: the errors ------------------------------------------------------------------------------

select throws_ok($$select public.redeem_dorm_invite('NUEXISTA')$$, 'P0001', 'invalid_code', 'an unknown code: invalid_code');
select throws_ok($$select public.redeem_dorm_invite('expirat1')$$, 'P0001', 'expired', 'an expired code: expired');
select throws_ok($$select public.redeem_dorm_invite('FOLOSIT1')$$, 'P0001', 'used_up', 'a code used as many times as allowed: used_up');

-- demo.nou joins with the demo code ----------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000004", "role": "authenticated"}';

select is(
  public.redeem_dorm_invite('  demo2026 '),
  'd0000000-0000-4000-8000-000000000102'::uuid,
  'demo.nou joins room 102 with DEMO2026 (spaces and lower case are fine)'
);
select is(public.my_dorm_room_id(), 'd0000000-0000-4000-8000-000000000102'::uuid, 'demo.nou now lives in room 102');
select throws_ok($$select public.redeem_dorm_invite('DEMO2026')$$, 'P0001', 'already_member', 'a second redeem: already_member');

set local role postgres;
select is(
  (select uses from public.dorm_invites where code = 'DEMO2026'), 1,
  'redeeming counts one use'
);

-- Revoking -----------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  format('select public.revoke_dorm_invite(%L)', (select code from made_by_member)),
  'P0001', 'not_allowed',
  'a roommate who did not create the code cannot revoke it'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok(
  format('select public.revoke_dorm_invite(%L)', (select code from made_by_member)),
  'the creator revokes their code'
);

set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  format('select public.redeem_dorm_invite(%L)', (select code from made_by_member)),
  'P0001', 'revoked',
  'a revoked code no longer works'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select lives_ok(
  format('select public.revoke_dorm_invite(%L)', (select code from made_by_admin)),
  'the dorm_admin revokes a code they made'
);
select lives_ok(
  $$select public.revoke_dorm_invite('PLIN1234')$$,
  'revoking works for any code of the dorm_admin''s dorm'
);
select throws_ok($$select public.revoke_dorm_invite('NUEXISTA')$$, 'P0001', 'invalid_code', 'revoking an unknown code: invalid_code');

-- A full room refuses, whatever the code says -------------------------------------------------------

set local role postgres;
update public.dorm_invites set revoked_at = null where code = 'PLIN1234';

set local role authenticated;
set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000002", "role": "authenticated"}';
select lives_ok($$select public.redeem_dorm_invite('PLIN1234')$$, 'the first person joins room 103');

set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok($$select public.redeem_dorm_invite('PLIN1234')$$, 'the second person joins room 103 (now full)');

set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000004", "role": "authenticated"}';
select throws_ok($$select public.redeem_dorm_invite('PLIN1234')$$, 'P0001', 'room_full', 'a third person: room_full');

set local request.jwt.claims = '{"sub": "c4300000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok($$select * from public.create_dorm_invite()$$, 'P0001', 'room_full', 'no new code for a full room');

-- Leaving -----------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000004", "role": "authenticated"}';

create temporary table before_leaving on commit drop as
select * from public.create_dorm_invite();

select lives_ok($$select public.leave_dorm_room()$$, 'demo.nou leaves room 102');
select is(public.my_dorm_room_id(), null::uuid, 'after leaving there is no room');
select throws_ok($$select public.leave_dorm_room()$$, 'P0001', 'not_member', 'leaving twice: not_member');

set local role postgres;
select isnt(
  (select revoked_at from public.dorm_invites where code = (select code from before_leaving)),
  null,
  'leaving revokes the codes the person made for that room'
);
select isnt(
  (select left_at from public.dorm_members where user_id = 'a0000000-0000-4000-8000-000000000004'),
  null,
  'the membership stays as history, with left_at'
);

-- After leaving, another code works.
insert into public.dorm_invites (dorm_room_id, code, created_by, max_uses)
values ('d0000000-0000-4000-8000-000000000104', 'MUTARE22', 'a0000000-0000-4000-8000-000000000003', 2);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is(
  public.redeem_dorm_invite('MUTARE22'),
  'd0000000-0000-4000-8000-000000000104'::uuid,
  'after leaving, a new code moves the person into another room'
);

-- anon ---------------------------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{}';

select throws_ok($$select public.redeem_dorm_invite('DEMO2026')$$, '42501', null, 'anon cannot redeem a code');
select throws_ok($$select * from public.create_dorm_invite()$$, '42501', null, 'anon cannot create a code');
select throws_ok($$select * from public.dorm_invites$$, '42501', null, 'anon cannot read dorm_invites');

select * from finish();

rollback;
