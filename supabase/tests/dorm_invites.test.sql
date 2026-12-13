-- TODO-43: pgTAP tests for dorm_invites, RLS, create_dorm_invite, redeem_dorm_invite,
-- revoke_dorm_invite and leave_dorm_room. Uses the demo dorm and DEMO2026 invite of seed.sql:
--   demo.rezident1 (a...01) and demo.rezident2 (a...02) in room 101 (capacity 4)
--   demo.admin (a...03) in room 204 and dorm_admin of the demo dorm.

begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

-- Three extra signed-in users with no room yet.
insert into auth.users (id, aud, role, email) values
  ('b0000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'nou1@stud.ubbcluj.ro'),
  ('b0000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'nou2@stud.ubbcluj.ro'),
  ('b0000000-0000-4000-8000-000000000013', 'authenticated', 'authenticated', 'nou3@stud.ubbcluj.ro');
-- They have accepted the privacy policy (TODO-61), or joining a room gives consent_required.
insert into public.consents (user_id, policy_version)
select id, public.current_policy_version() from auth.users where email like 'nou_@stud.ubbcluj.ro';

-- RLS and permissions ----------------------------------------------------------------------------

select results_eq(
  $$select count(*)::int from pg_class where oid = 'public.dorm_invites'::regclass and relrowsecurity$$,
  array[1],
  'RLS is enabled on dorm_invites'
);

set local role anon;

select is_empty('select * from public.dorm_invites', 'anon cannot read dorm_invites');
select throws_ok('select * from public.create_dorm_invite()', '42501', null, 'anon cannot call create_dorm_invite');
select throws_ok($$select public.redeem_dorm_invite('DEMO2026')$$, '42501', null, 'anon cannot call redeem_dorm_invite');
select throws_ok($$select public.revoke_dorm_invite('DEMO2026')$$, '42501', null, 'anon cannot call revoke_dorm_invite');
select throws_ok('select public.leave_dorm_room()', '42501', null, 'anon cannot call leave_dorm_room');

-- Direct writes are refused for authenticated users
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$insert into public.dorm_invites (dorm_room_id, code, created_by, max_uses)
    values ('d0000000-0000-4000-8000-000000000101', 'HACK1234', 'a0000000-0000-4000-8000-000000000001', 2)$$,
  '42501',
  null,
  'direct insert into dorm_invites is refused'
);

-- Select RLS: demo.rezident1 does not see demo.admin's DEMO2026 invite
select is_empty('select * from public.dorm_invites', 'a resident does not see invites created by someone else');

-- create_dorm_invite -----------------------------------------------------------------------------

-- Stranger cannot create an invite
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000011", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000101')$$,
  'P0001',
  'not_member',
  'a stranger cannot create an invite'
);

-- Resident of room 101 cannot create an invite for room 102
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000102')$$,
  'P0001',
  'not_member',
  'a resident cannot create an invite for another room'
);

-- Resident creates an invite for their own room (default arg = my_dorm_room_id())
create temp table t_created as
select * from public.create_dorm_invite();

select is((select char_length(code) from t_created), 8, 'generated invite code has 8 characters');
select ok(
  (select code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' from t_created),
  'generated invite code omits confusing characters 0/O/1/I/L'
);
select is((select max_uses from t_created), 2, 'max_uses equals free places in room 101 (4 - 2 = 2)');
select is((select uses from t_created), 0, 'new invite starts with 0 uses');

-- Creator can now read their own invite
select results_eq(
  'select count(*)::int from public.dorm_invites',
  array[1],
  'the creator can read their own invite'
);

-- dorm_admin reads all invites in their dorm and can create for any room (room 103, capacity 2, empty)
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  'select count(*)::int from public.dorm_invites',
  array[2],
  'dorm_admin sees both DEMO2026 and the resident''s invite'
);

create temp table t_admin_invite as
select * from public.create_dorm_invite('d0000000-0000-4000-8000-000000000103');

select is((select max_uses from t_admin_invite), 2, 'dorm_admin can create an invite for any room in their dorm');

-- redeem_dorm_invite -----------------------------------------------------------------------------

-- Already a member -> already_member
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.redeem_dorm_invite('DEMO2026')$$,
  'P0001',
  'already_member',
  'an existing member gets already_member'
);

-- Stranger tries unknown code -> invalid_code
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000011", "role": "authenticated"}';

select throws_ok(
  $$select public.redeem_dorm_invite('NOPE9999')$$,
  'P0001',
  'invalid_code',
  'an unknown code gives invalid_code'
);

-- Stranger redeems seeded DEMO2026 (with lowercase + space normalization)
select is(
  public.redeem_dorm_invite('demo 2026'),
  'd0000000-0000-4000-8000-000000000101'::uuid,
  'a stranger joins room 101 using DEMO2026'
);
select is(
  public.my_dorm_room_id(),
  'd0000000-0000-4000-8000-000000000101'::uuid,
  'my_dorm_room_id() reflects the joined room'
);

-- Second redeem by same user -> already_member
select throws_ok(
  $$select public.redeem_dorm_invite('DEMO2026')$$,
  'P0001',
  'already_member',
  'redeeming again after joining gives already_member'
);

-- Second stranger fills room 101 (now 4/4) using DEMO2026 (now uses = 2/2)
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000012", "role": "authenticated"}';
select is(
  public.redeem_dorm_invite('DEMO2026'),
  'd0000000-0000-4000-8000-000000000101'::uuid,
  'second stranger fills the last bed of room 101'
);

-- Creating an invite for now-full room 101 -> room_full
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  'select * from public.create_dorm_invite()',
  'P0001',
  'room_full',
  'create_dorm_invite refuses when the room is full'
);

-- Third stranger tries DEMO2026 (uses = max_uses) -> used_up
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000013", "role": "authenticated"}';
select throws_ok(
  $$select public.redeem_dorm_invite('DEMO2026')$$,
  'P0001',
  'used_up',
  'an exhausted code gives used_up'
);

-- Third stranger tries resident's invite (still 0/2 uses, but room 101 is full) -> room_full
select throws_ok(
  format('select public.redeem_dorm_invite(%L)', (select code from t_created)),
  'P0001',
  'room_full',
  'a code with remaining uses still gives room_full when the room is at capacity'
);

-- Expired code -> expired
set local role postgres;
insert into public.dorm_invites (dorm_room_id, code, created_by, created_at, expires_at, max_uses) values
  ('d0000000-0000-4000-8000-000000000103', 'OLD2025A', 'a0000000-0000-4000-8000-000000000003',
   now() - interval '10 days', now() - interval '1 hour', 2);

set local role authenticated;
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000013", "role": "authenticated"}';

select throws_ok(
  $$select public.redeem_dorm_invite('OLD2025A')$$,
  'P0001',
  'expired',
  'an expired code gives expired'
);

-- revoke_dorm_invite -----------------------------------------------------------------------------

-- Another resident (demo.rezident2) cannot revoke demo.rezident1's invite
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  format('select public.revoke_dorm_invite(%L)', (select code from t_created)),
  'P0001',
  'not_allowed',
  'another resident cannot revoke someone else''s invite'
);

-- Unknown code -> invalid_code
select throws_ok(
  $$select public.revoke_dorm_invite('NOPE9999')$$,
  'P0001',
  'invalid_code',
  'revoking an unknown code gives invalid_code'
);

-- Creator revokes their own invite
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok(
  format('select public.revoke_dorm_invite(%L)', (select code from t_created)),
  'the creator can revoke their own invite'
);

-- Revoked code gives revoked on redeem
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000013", "role": "authenticated"}';
select throws_ok(
  format('select public.redeem_dorm_invite(%L)', (select code from t_created)),
  'P0001',
  'revoked',
  'a revoked code gives revoked'
);

-- leave_dorm_room --------------------------------------------------------------------------------

-- Stranger cannot leave
select throws_ok(
  'select public.leave_dorm_room()',
  'P0001',
  'not_member',
  'a stranger cannot leave a room'
);

-- nou1 leaves room 101 and can then join room 103 via t_admin_invite
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000011", "role": "authenticated"}';
select lives_ok('select public.leave_dorm_room()', 'an active member can leave their room');
select is(
  public.redeem_dorm_invite((select code from t_admin_invite)),
  'd0000000-0000-4000-8000-000000000103'::uuid,
  'after leaving, the user can redeem another invite code'
);

select * from finish();

rollback;
