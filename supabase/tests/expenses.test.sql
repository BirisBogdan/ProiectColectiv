-- TODO-49: pgTAP tests for expenses, expense_splits, settlements and their functions.
-- Uses seed.sql: demo.coleg1/2/3 (a...05/06/07) in room 202 with a 30 lei expense paid by
-- demo.coleg1 for all three, and demo.rezident1 (a...01) in room 101.

begin;

create extension if not exists pgtap with schema extensions;

select plan(36);

insert into auth.users (id, aud, role, email) values
  ('c4900000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.49@stud.ubbcluj.ro');

-- Schema ----------------------------------------------------------------------------------------

select has_table('public', 'expenses', 'expenses exists');
select has_table('public', 'expense_splits', 'expense_splits exists');
select has_table('public', 'settlements', 'settlements exists');
select results_eq(
  $$select count(*)::int from pg_class
    where oid in ('public.expenses'::regclass, 'public.expense_splits'::regclass, 'public.settlements'::regclass)
      and relrowsecurity$$,
  array[3],
  'RLS is enabled on all three tables'
);

-- The seeded expense: 30 lei paid by coleg1 for three -------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000006", "role": "authenticated"}';

select results_eq(
  'select display_name, balance_cents, is_me, is_active from public.room_balances() order by display_name',
  $$values ('demo.coleg1'::text, 2000::bigint, false, true), ('demo.coleg2', -1000, true, true), ('demo.coleg3', -1000, false, true)$$,
  '30 lei paid by one of three: +20 lei for them, -10 lei for each of the others'
);
select is((select sum(balance_cents)::bigint from public.room_balances()), 0::bigint, 'the balances add up to 0');

-- Someone from another room -------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is_empty(
  $$select 1 from public.expenses where dorm_room_id = 'd0000000-0000-4000-8000-000000000202'$$,
  'someone from another room sees none of the room''s expenses'
);
select is_empty(
  $$select 1 from public.expense_splits where expense_id = 'e0000000-0000-4000-8000-000000000001'$$,
  'nor its splits'
);
select is_empty(
  $$select 1 from public.room_balances() where display_name like 'demo.coleg%'$$,
  'nor its people in room_balances()'
);
select throws_ok(
  $$select public.record_settlement('a0000000-0000-4000-8000-000000000005', 100)$$,
  'P0001', 'invalid', 'nor can they record a payment to someone who never lived in their room'
);

-- Settling up brings everyone to 0 -------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000006", "role": "authenticated"}';
select lives_ok(
  $$select public.record_settlement('a0000000-0000-4000-8000-000000000005', 1000)$$,
  'coleg2 pays coleg1 back 10 lei'
);
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000007", "role": "authenticated"}';
select lives_ok(
  $$select public.record_settlement('a0000000-0000-4000-8000-000000000005', 1000)$$,
  'coleg3 pays coleg1 back 10 lei'
);
select results_eq(
  'select balance_cents from public.room_balances()',
  $$values (0::bigint), (0::bigint), (0::bigint)$$,
  'after both payments everyone is at 0'
);
select throws_ok(
  $$select public.record_settlement('a0000000-0000-4000-8000-000000000007', 100)$$,
  'P0001', 'invalid', 'a payment to yourself: invalid'
);
select throws_ok(
  $$select public.record_settlement('a0000000-0000-4000-8000-000000000005', 0)$$,
  'P0001', 'invalid', 'a payment of 0: invalid'
);

-- Splitting -----------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';

create temporary table ten_lei on commit drop as
select public.add_expense(
  1000, 'Hârtie', current_date, null,
  array['a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000007']::uuid[]
) as id;

select results_eq(
  $$select user_id::text, share_cents from public.expense_splits where expense_id = (select id from ten_lei) order by user_id$$,
  $$values ('a0000000-0000-4000-8000-000000000005', 334), ('a0000000-0000-4000-8000-000000000006', 333), ('a0000000-0000-4000-8000-000000000007', 333)$$,
  '10 lei among 3: 334 + 333 + 333, the extra ban to the payer'
);

create temporary table paid_by_other on commit drop as
select public.add_expense(
  1001, 'Sare și piper', current_date, 'a0000000-0000-4000-8000-000000000006',
  array['a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000007']::uuid[]
) as id;

select results_eq(
  $$select paid_by::text, created_by::text from public.expenses where id = (select id from paid_by_other)$$,
  $$values ('a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000005')$$,
  'someone can record an expense a roommate paid'
);
select results_eq(
  $$select share_cents from public.expense_splits where expense_id = (select id from paid_by_other) order by user_id$$,
  $$values (333), (335), (333)$$,
  '10.01 lei among 3: the 2 extra bani go to the payer'
);

create temporary table payer_outside on commit drop as
select public.add_expense(
  1001, 'Cadou pentru coleg', current_date, null,
  array['a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000007']::uuid[]
) as id;

select results_eq(
  $$select share_cents from public.expense_splits where expense_id = (select id from payer_outside) order by user_id$$,
  $$values (501), (500)$$,
  'when the payer does not share it, the extra ban goes to the first in the list'
);
select is_empty(
  $$select e.id from public.expenses e join public.expense_splits s on s.expense_id = e.id
    group by e.id, e.amount_cents having sum(s.share_cents) <> e.amount_cents$$,
  'for every expense, the shares add up to the amount'
);
select is((select sum(balance_cents)::bigint from public.room_balances()), 0::bigint, 'the balances still add up to 0');

select throws_ok(
  $$select public.add_expense(500, 'Pizza', current_date, null,
      array['a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001']::uuid[])$$,
  'P0001', 'invalid', 'splitting with someone from another room: invalid'
);
select throws_ok(
  $$select public.add_expense(0, 'Nimic', current_date, null, array['a0000000-0000-4000-8000-000000000005']::uuid[])$$,
  'P0001', 'invalid', 'an amount of 0: invalid'
);
select throws_ok(
  $$select public.add_expense(500, 'Viitor', current_date + 2, null, array['a0000000-0000-4000-8000-000000000005']::uuid[])$$,
  'P0001', 'invalid', 'a date in the future: invalid'
);
select throws_ok(
  $$select public.add_expense(500, 'Nimeni', current_date, null, '{}'::uuid[])$$,
  'P0001', 'invalid', 'nobody to split with: invalid'
);
select throws_ok(
  $$insert into public.expenses (dorm_room_id, paid_by, amount_cents, description, spent_on, created_by)
    values ('d0000000-0000-4000-8000-000000000202', 'a0000000-0000-4000-8000-000000000005', 100, 'Direct', current_date, 'a0000000-0000-4000-8000-000000000005')$$,
  '42501', null, 'nobody writes expenses directly'
);

-- Deleting --------------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000006", "role": "authenticated"}';
select throws_ok(
  format('select public.delete_expense(%L)', (select id from ten_lei)),
  'P0001', 'not_allowed', 'only who recorded an expense can delete it'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select lives_ok(format('select public.delete_expense(%L)', (select id from ten_lei)), 'who recorded it deletes it');
select throws_ok(
  format('select public.delete_expense(%L)', (select id from ten_lei)),
  'P0001', 'not_found', 'deleting twice: not_found'
);

set local role postgres;
update public.expenses set created_at = now() - interval '49 hours' where id = (select id from payer_outside);
set local role authenticated;

select throws_ok(
  format('select public.delete_expense(%L)', (select id from payer_outside)),
  'P0001', 'too_late', 'after 48 hours an expense can no longer be deleted'
);
select is((select sum(balance_cents)::bigint from public.room_balances()), 0::bigint, 'a deleted expense leaves the balances at 0 in total');

-- Leaving the room -------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000007", "role": "authenticated"}';
select lives_ok('select public.leave_dorm_room()', 'coleg3 moves out');
select throws_ok('select * from public.room_balances()', 'P0001', 'not_member', 'who left no longer sees the room''s balances');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';
select results_eq(
  $$select is_active, balance_cents <> 0 from public.room_balances() where display_name = 'demo.coleg3'$$,
  $$values (false, true)$$,
  'the roommates still see the balance of who left'
);

-- Strangers and anon ----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "c4900000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok('select * from public.room_balances()', 'P0001', 'not_member', 'someone without a room: not_member');

set local role anon;
set local request.jwt.claims = '{}';
select throws_ok('select * from public.expenses', '42501', null, 'anon cannot read expenses');

select * from finish();

rollback;
