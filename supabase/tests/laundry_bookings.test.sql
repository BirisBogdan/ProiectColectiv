-- TODO-44: pgTAP tests for laundry_bookings, book/cancel, laundry_day and the slot rules.
-- Uses the demo dorm of seed.sql: demo.rezident1/2 (a...01/02) are members, the 4 demo machines.
-- now() is fixed inside a transaction, so "tomorrow" slots are always in the future.

begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

insert into auth.users (id, aud, role, email) values
  ('c4400000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.44@stud.ubbcluj.ro');

-- The values the tests use, readable by every role.
create temporary table t on commit drop as
select
  (select id from public.laundry_machines where label = 'Mașina 1, parter') as m1,
  (select id from public.laundry_machines where label = 'Mașina 2, parter') as m2,
  (select id from public.laundry_machines where label = 'Mașina 3, etajul 1') as m3,
  (select id from public.laundry_machines where label = 'Uscătorul, parter') as dryer,
  'd0000000-0000-4000-8000-000000000001'::uuid as dorm,
  (now() at time zone 'Europe/Bucharest')::date as today,
  ((now() at time zone 'Europe/Bucharest')::date + 1 + time '07:00') at time zone 'Europe/Bucharest' as t0700,
  ((now() at time zone 'Europe/Bucharest')::date + 1 + time '07:15') at time zone 'Europe/Bucharest' as t0715,
  ((now() at time zone 'Europe/Bucharest')::date + 1 + time '08:30') at time zone 'Europe/Bucharest' as t0830,
  ((now() at time zone 'Europe/Bucharest')::date + 1 + time '10:00') at time zone 'Europe/Bucharest' as t1000,
  ((now() at time zone 'Europe/Bucharest')::date + 1 + time '11:30') at time zone 'Europe/Bucharest' as t1130,
  ((now() at time zone 'Europe/Bucharest')::date - 1 + time '07:00') at time zone 'Europe/Bucharest' as yesterday0700,
  ((now() at time zone 'Europe/Bucharest')::date + 6 + time '07:00') at time zone 'Europe/Bucharest' as day6_0700,
  ((now() at time zone 'Europe/Bucharest')::date + 7 + time '07:00') at time zone 'Europe/Bucharest' as day7_0700;
grant select on t to anon, authenticated, service_role;

-- Schema and rules ----------------------------------------------------------------------------

select has_table('public', 'laundry_bookings', 'laundry_bookings exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.laundry_bookings'::regclass$$,
  array[true],
  'RLS is enabled on laundry_bookings'
);
select results_eq(
  'select slot_minutes, opens_at, closes_at, book_ahead_days, max_future_bookings from public.laundry_rules()',
  $$values (90, time '07:00', time '23:00', 7, 2)$$,
  'the demo rules: 90-minute slots, 07:00-23:00, 7 days ahead, 2 future bookings'
);

select results_eq(
  $$select count(*)::int, min(s), max(s) from public.laundry_slot_starts('2026-12-07') s$$,
  $$values (10, timestamptz '2026-12-07 07:00 Europe/Bucharest', timestamptz '2026-12-07 20:30 Europe/Bucharest')$$,
  'a normal day has 10 slots, from 07:00 to the one starting 20:30 (ends 22:00)'
);
select is(
  (select min(s) from public.laundry_slot_starts('2026-12-07') s),
  timestamptz '2026-12-07 05:00+00',
  'in winter 07:00 in Bucharest is 05:00 UTC'
);
select results_eq(
  $$select count(*)::int, min(s) from public.laundry_slot_starts('2026-10-25') s$$,
  $$values (10, timestamptz '2026-10-25 05:00+00')$$,
  'the day the clocks go back (25 Oct 2026): still 10 slots, the first at 07:00 local = 05:00 UTC'
);
select is(
  (select min(s) from public.laundry_slot_starts('2026-10-24') s),
  timestamptz '2026-10-24 04:00+00',
  'the day before, in summer time, 07:00 local is 04:00 UTC'
);
select results_eq(
  $$select count(*)::int, min(s) from public.laundry_slot_starts('2026-03-29') s$$,
  $$values (10, timestamptz '2026-03-29 04:00+00')$$,
  'the day the clocks go forward (29 Mar 2026): 10 slots, the first at 07:00 local = 04:00 UTC'
);

-- Booking ---------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temporary table first_booking on commit drop as
select * from public.book_laundry_slot((select m1 from t), (select t0700 from t));

select results_eq(
  'select machine_label, starts_at, ends_at - starts_at, status, cancel_reason from first_booking',
  $$select 'Mașina 1, parter'::text, t0700, interval '90 minutes', 'active'::text, null::text from t$$,
  'demo.rezident1 books tomorrow 07:00 on Mașina 1: a 90-minute active booking'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select t0700 from t))',
  'P0001', 'slot_taken',
  'demo.rezident2 books the same slot: slot_taken'
);

create temporary table second_booking on commit drop as
select * from public.book_laundry_slot((select m1 from t), (select t0830 from t));

select is((select count(*)::int from second_booking), 1, 'the next slot (08:30) is free for demo.rezident2');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select t0715 from t))',
  'P0001', 'invalid_slot', '07:15 is not the start of a slot: invalid_slot'
);
select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select yesterday0700 from t))',
  'P0001', 'invalid_slot', 'a slot in the past: invalid_slot'
);
select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select day7_0700 from t))',
  'P0001', 'invalid_slot', '7 days from today is beyond the window: invalid_slot'
);
select lives_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select day6_0700 from t))',
  '6 days from today is the last bookable day'
);
select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select t1000 from t))',
  'P0001', 'too_many_bookings', 'a third future booking: too_many_bookings'
);

set local role postgres;
update public.laundry_machines set status = 'out_of_order' where id = (select m2 from t);
update public.laundry_machines set status = 'retired' where id = (select dryer from t);
set local role authenticated;

select throws_ok(
  'select * from public.book_laundry_slot((select m2 from t), (select t1130 from t))',
  'P0001', 'machine_unavailable', 'a machine out of order cannot be booked'
);
select throws_ok(
  $$select * from public.book_laundry_slot('00000000-0000-4000-8000-000000000000', (select t1130 from t))$$,
  'P0001', 'machine_unavailable', 'an unknown machine: machine_unavailable'
);

-- A stranger ----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "c4400000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select t1130 from t))',
  'P0001', 'not_member', 'someone who does not live in the dorm cannot book'
);
select throws_ok(
  'select * from public.laundry_day((select dorm from t), (select today from t))',
  'P0001', 'not_member', 'a stranger cannot see the dorm''s laundry day'
);
select is_empty('select * from public.laundry_bookings', 'a stranger reads no bookings');

-- laundry_day ---------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  $$select state, booking_id is null from public.laundry_day((select dorm from t), (select today + 1 from t))
    where machine_id = (select m1 from t) and starts_at = (select t0700 from t)$$,
  $$values ('booked'::text, true)$$,
  'someone else''s booking shows as "booked", without a booking id'
);
select results_eq(
  $$select state, booking_id from public.laundry_day((select dorm from t), (select today + 1 from t))
    where machine_id = (select m1 from t) and starts_at = (select t0830 from t)$$,
  $$select 'mine'::text, id from second_booking$$,
  'your own booking shows as "mine", with its id to cancel it'
);
select results_eq(
  $$select state from public.laundry_day((select dorm from t), (select today + 1 from t))
    where machine_id = (select m1 from t) and starts_at = (select t1000 from t)$$,
  array['free'],
  'an unbooked slot is "free"'
);
select ok(
  pg_get_function_result('public.laundry_day(uuid, date)'::regprocedure) not like '%user_id%',
  'laundry_day returns no user_id column'
);
select is_empty(
  $$select 1 from public.laundry_day((select dorm from t), (select today from t))
    where starts_at <= now() and state <> 'past'$$,
  'today, every slot that has started is "past"'
);
select results_eq(
  $$select array_agg(distinct machine_label order by machine_label)
    from public.laundry_day((select dorm from t), (select today + 1 from t))$$,
  $$values (array['Mașina 1, parter', 'Mașina 2, parter', 'Mașina 3, etajul 1'])$$,
  'a machine out of order still shows (with its status), a retired one does not'
);
select results_eq(
  $$select distinct machine_status from public.laundry_day((select dorm from t), (select today + 1 from t))
    where machine_id = (select m2 from t)$$,
  array['out_of_order'],
  'the grid says which machine is out of order'
);
select is(
  (select count(*)::int from public.laundry_day((select dorm from t), (select today + 1 from t))),
  30,
  '3 machines x 10 slots'
);

-- RLS and direct writes ----------------------------------------------------------------------------

select results_eq(
  'select count(*)::int from public.laundry_bookings',
  array[1],
  'a member reads only their own bookings'
);
select throws_ok(
  $$insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
    select m3, 'a0000000-0000-4000-8000-000000000002', t1130, t1130 + interval '90 minutes' from t$$,
  '42501', null,
  'nobody books by writing the table directly'
);

set local role service_role;

select throws_ok(
  $$insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
    select m1, 'a0000000-0000-4000-8000-000000000002', t0700 + interval '30 minutes', t0700 + interval '2 hours' from t$$,
  '23P01', null,
  'an overlapping booking is refused even for service_role (the exclusion constraint)'
);

-- Cancelling -----------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  format('select public.cancel_laundry_booking(%L)', (select id from first_booking)),
  'P0001', 'not_found', 'you cannot cancel someone else''s booking'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok(
  format('select public.cancel_laundry_booking(%L)', (select id from first_booking)),
  'demo.rezident1 cancels their 07:00 booking'
);
select throws_ok(
  format('select public.cancel_laundry_booking(%L)', (select id from first_booking)),
  'P0001', 'not_found', 'cancelling twice: not_found'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok(
  'select * from public.book_laundry_slot((select m1 from t), (select t0700 from t))',
  'a cancelled slot can be booked again'
);

set local role postgres;
insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
select m3, 'a0000000-0000-4000-8000-000000000001', now() - interval '30 minutes', now() + interval '60 minutes' from t;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.cancel_laundry_booking(
      (select id from public.laundry_bookings where starts_at < now() and status = 'active'))$$,
  'P0001', 'already_started', 'a booking that has started cannot be cancelled'
);

-- Leaving the room cancels future bookings ------------------------------------------------------------

select lives_ok('select public.leave_dorm_room()', 'demo.rezident1 leaves the room');

set local role postgres;

select results_eq(
  $$select status, cancel_reason from public.laundry_bookings
    where user_id = 'a0000000-0000-4000-8000-000000000001' and starts_at = (select day6_0700 from t)$$,
  $$values ('cancelled'::text, 'left_room'::text)$$,
  'their future booking is cancelled with the reason left_room'
);
select results_eq(
  $$select status from public.laundry_bookings
    where user_id = 'a0000000-0000-4000-8000-000000000001' and starts_at < now()$$,
  array['active'],
  'a booking that already started is left alone'
);

-- anon -----------------------------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{}';

select throws_ok('select * from public.laundry_day((select dorm from t), (select today from t))', '42501', null, 'anon cannot read the laundry day');
select throws_ok('select * from public.book_laundry_slot((select m1 from t), (select t1130 from t))', '42501', null, 'anon cannot book');
select throws_ok('select * from public.laundry_bookings', '42501', null, 'anon cannot read laundry_bookings');

select * from finish();

rollback;
