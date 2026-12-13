-- TODO-61: pgTAP tests for consents, has_current_consent, my_consent_status, accept_consent and
-- the consent_required rule on the dorm tables. Uses the demo seed: demo.nou (a...08, room 104)
-- has not accepted the policy; demo.rezident1 (a...01) and demo.rezident2 (a...02) have.

begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Tomorrow 10:00 in Europe/Bucharest: a valid laundry slot.
create temp table t_ctx as
select
  (select id from public.laundry_machines where label = 'Mașina 3, etajul 1') as machine,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '10:00') at time zone 'Europe/Bucharest' as slot;
grant select on t_ctx to anon, authenticated;

-- Schema ------------------------------------------------------------------------------------------

select has_table('public', 'consents', 'consents exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.consents'::regclass$$,
  array[true],
  'RLS is enabled on consents'
);
select is(public.current_policy_version(), '2026-12', 'the current policy version is 2026-12');

-- anon --------------------------------------------------------------------------------------------

set local role anon;
select throws_ok('select * from public.consents', '42501', null, 'anon cannot read consents');
select throws_ok('select public.has_current_consent()', '42501', null, 'anon cannot call has_current_consent');
select throws_ok($$select public.accept_consent('2026-12')$$, '42501', null, 'anon cannot call accept_consent');

-- Without consent, no dorm write -------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000008", "role": "authenticated"}';

select is(public.has_current_consent(), false, 'demo.nou has not accepted the policy');
select results_eq(
  'select current_version, accepted_at from public.my_consent_status()',
  $$values ('2026-12'::text, null::timestamptz)$$,
  'my_consent_status: the current version, not accepted'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select machine from t_ctx), (select slot from t_ctx)),
  'P0001', 'consent_required', 'without consent a booking is refused'
);
select throws_ok(
  $$select * from public.create_maintenance_report('plumbing', 'Curge robinetul de la chiuvetă.', null, true)$$,
  'P0001', 'consent_required', 'without consent a maintenance report is refused'
);
select throws_ok(
  $$select * from public.post_announcement('noise', 'Liniște, vă rog', '', false)$$,
  'P0001', 'consent_required', 'without consent an announcement is refused'
);
select throws_ok(
  $$select public.add_expense(1000, 'Detergent', current_date, null, array['a0000000-0000-4000-8000-000000000008']::uuid[])$$,
  'P0001', 'consent_required', 'without consent an expense is refused'
);
select throws_ok(
  $$select public.ask_to_borrow('Fier de călcat')$$,
  'P0001', 'consent_required', 'without consent a loan request is refused'
);
select throws_ok(
  $$select public.offer_to_lend((select id from public.dorm_loan_board() where item = 'Fier de călcat'))$$,
  'P0001', 'consent_required', 'without consent offering to lend is refused'
);
select throws_ok(
  $$select * from public.create_dorm_invite()$$,
  'P0001', 'consent_required', 'without consent creating an invite is refused'
);
select is_empty(
  $$select 1 from public.laundry_bookings b
    join public.laundry_machines m on m.id = b.machine_id where b.user_id = 'a0000000-0000-4000-8000-000000000008'$$,
  'nothing was written'
);

-- Accepting ----------------------------------------------------------------------------------------

select throws_ok(
  $$select public.accept_consent('2025-01')$$,
  'P0001', 'invalid_version', 'an old version cannot be accepted'
);
select throws_ok(
  $$select public.accept_consent(null)$$,
  'P0001', 'invalid_version', 'a null version cannot be accepted'
);
select lives_ok($$select public.accept_consent('2026-12')$$, 'demo.nou accepts the current version');
select is(public.has_current_consent(), true, 'after accepting, has_current_consent is true');
select isnt_empty(
  'select 1 from public.my_consent_status() where accepted_at is not null',
  'my_consent_status shows when it was accepted'
);
select results_eq(
  $$select public.accept_consent('2026-12') = (select accepted_at from public.my_consent_status())$$,
  array[true],
  'accepting again keeps the first time'
);
select lives_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select machine from t_ctx), (select slot from t_ctx)),
  'after accepting, the booking works'
);

-- Who sees and writes what ------------------------------------------------------------------------

select results_eq(
  'select user_id::text, policy_version from public.consents',
  $$values ('a0000000-0000-4000-8000-000000000008'::text, '2026-12'::text)$$,
  'a user reads only their own consent'
);
select throws_ok(
  $$insert into public.consents (user_id, policy_version) values ('a0000000-0000-4000-8000-000000000001', '2026-12')$$,
  '42501', null, 'nobody adds a consent for someone else'
);
select throws_ok(
  $$insert into public.consents (user_id, policy_version) values ('a0000000-0000-4000-8000-000000000008', '2020-01')$$,
  '42501', null, 'nobody adds a consent for another version'
);
select throws_ok(
  $$insert into public.consents (user_id, policy_version, accepted_at) values ('a0000000-0000-4000-8000-000000000008', '2026-12', now() - interval '1 year')$$,
  '42501', null, 'accepted_at cannot be chosen by the client'
);
select throws_ok(
  $$update public.consents set accepted_at = now() - interval '1 year'$$,
  '42501', null, 'nobody changes a consent'
);
select throws_ok(
  'delete from public.consents',
  '42501', null, 'nobody deletes a consent from the app'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is_empty(
  $$select 1 from public.consents where user_id = 'a0000000-0000-4000-8000-000000000008'$$,
  'another user does not see demo.nou''s consent'
);

-- A new version of the text: everyone accepts again --------------------------------------------------

reset role;
create or replace function public.current_policy_version()
returns text language sql immutable set search_path = '' as $$ select '2027-01'::text; $$;
set local role authenticated;

select is(public.has_current_consent(), false, 'after a new version, the old consent no longer counts');
select throws_ok(
  $$select public.ask_to_borrow('Uscător de rufe')$$,
  'P0001', 'consent_required', 'after a new version, writing needs consent again'
);
select lives_ok(
  'select public.leave_dorm_room()',
  'leaving the room never needs consent'
);

select * from finish();
rollback;
