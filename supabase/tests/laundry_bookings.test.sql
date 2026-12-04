-- TODO-44: pgTAP tests for laundry_bookings, overlap exclusion constraint, RLS,
-- book_laundry_slot, cancel_laundry_booking, laundry_day (including DST) and
-- leave_dorm_room() cancelling future bookings.

begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

-- A stranger (signed in, not in any dorm)
insert into auth.users (id, aud, role, email) values
  ('b0000000-0000-4000-8000-000000000021', 'authenticated', 'authenticated', 'strain.laundry@stud.ubbcluj.ro');

-- Pick two machines from the demo dorm and add an out_of_order + retired machine for testing
create temp table t_ctx as
select
  'd0000000-0000-4000-8000-000000000001'::uuid as dorm_id,
  (select id from public.laundry_machines where label = 'Mașina 1, parter') as m1,
  (select id from public.laundry_machines where label = 'Mașina 2, parter') as m2,
  -- Tomorrow in Europe/Bucharest, so 07:00, 08:30, 10:00 are guaranteed in the future and within 7 days.
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '07:00') at time zone 'Europe/Bucharest' as slot1,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '08:30') at time zone 'Europe/Bucharest' as slot2,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '10:00') at time zone 'Europe/Bucharest' as slot3,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '07:15') at time zone 'Europe/Bucharest' as misaligned_slot,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '22:00') at time zone 'Europe/Bucharest' as late_slot,
  (((now() at time zone 'Europe/Bucharest')::date + 8) + time '07:00') at time zone 'Europe/Bucharest' as too_far_slot,
  (((now() at time zone 'Europe/Bucharest')::date - 1) + time '07:00') at time zone 'Europe/Bucharest' as past_slot,
  ((now() at time zone 'Europe/Bucharest')::date + 1) as tomorrow;

grant select on t_ctx to anon, authenticated;

insert into public.laundry_machines (id, dorm_id, label, kind, status) values
  ('d0000000-0000-4000-8000-000000000901', 'd0000000-0000-4000-8000-000000000001', 'Mașina defectă', 'washer', 'out_of_order'),
  ('d0000000-0000-4000-8000-000000000902', 'd0000000-0000-4000-8000-000000000001', 'Mașina retrasă', 'washer', 'retired');

-- RLS and permissions ----------------------------------------------------------------------------

select results_eq(
  $$select count(*)::int from pg_class where oid = 'public.laundry_bookings'::regclass and relrowsecurity$$,
  array[1],
  'RLS is enabled on laundry_bookings'
);

set local role anon;

select is_empty('select * from public.laundry_bookings', 'anon cannot read laundry_bookings');
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  '42501',
  null,
  'anon cannot call book_laundry_slot'
);
select throws_ok(
  format('select * from public.laundry_day(%L, %L)', (select dorm_id from t_ctx), (select tomorrow from t_ctx)),
  '42501',
  null,
  'anon cannot call laundry_day'
);

-- Direct insert refused for authenticated
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  format(
    'insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at) values (%L, %L, %L, %L)',
    (select m1 from t_ctx),
    'a0000000-0000-4000-8000-000000000001',
    (select slot1 from t_ctx),
    (select slot1 + interval '90 minutes' from t_ctx)
  ),
  '42501',
  null,
  'direct insert into laundry_bookings is refused for authenticated'
);

-- Stranger cannot book or read laundry_day
set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000021", "role": "authenticated"}';

select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  'P0001',
  'not_member',
  'a stranger cannot book a laundry slot'
);
select throws_ok(
  format('select * from public.laundry_day(%L, %L)', (select dorm_id from t_ctx), (select tomorrow from t_ctx)),
  'P0001',
  'not_member',
  'a stranger cannot read laundry_day'
);

-- Exclusion constraint even under service_role / postgres ----------------------------------------

set local role postgres;

insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
values (
  (select m2 from t_ctx),
  'a0000000-0000-4000-8000-000000000003',
  (select slot1 from t_ctx),
  (select slot1 + interval '90 minutes' from t_ctx)
);

select throws_ok(
  format(
    'insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at) values (%L, %L, %L, %L)',
    (select m2 from t_ctx),
    'a0000000-0000-4000-8000-000000000002',
    (select slot1 + interval '30 minutes' from t_ctx),
    (select slot1 + interval '120 minutes' from t_ctx)
  ),
  '23P01',
  null,
  'overlapping active booking is refused by the exclusion constraint even for postgres/service_role'
);

-- Adjacent slot [08:30, 10:00) does not overlap [07:00, 08:30)
select lives_ok(
  format(
    'insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at) values (%L, %L, %L, %L)',
    (select m2 from t_ctx),
    'a0000000-0000-4000-8000-000000000003',
    (select slot2 from t_ctx),
    (select slot2 + interval '90 minutes' from t_ctx)
  ),
  'adjacent half-open slots [07:00, 08:30) and [08:30, 10:00) do not overlap'
);

-- Clean up postgres test rows so demo.admin has clean slate
delete from public.laundry_bookings where machine_id = (select m2 from t_ctx);

-- book_laundry_slot validation -------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', 'd0000000-0000-4000-8000-000000000901', (select slot1 from t_ctx)),
  'P0001',
  'machine_unavailable',
  'an out_of_order machine cannot be booked'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', 'd0000000-0000-4000-8000-000000000902', (select slot1 from t_ctx)),
  'P0001',
  'machine_unavailable',
  'a retired machine cannot be booked'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select past_slot from t_ctx)),
  'P0001',
  'invalid_slot',
  'a slot in the past gives invalid_slot'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select misaligned_slot from t_ctx)),
  'P0001',
  'invalid_slot',
  'a misaligned start time gives invalid_slot'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select late_slot from t_ctx)),
  'P0001',
  'invalid_slot',
  'a slot ending after 23:00 gives invalid_slot'
);
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select too_far_slot from t_ctx)),
  'P0001',
  'invalid_slot',
  'a slot more than 7 days ahead gives invalid_slot'
);

-- Booking slot1 succeeds
create temp table t_b1 as
select * from public.book_laundry_slot((select m1 from t_ctx), (select slot1 from t_ctx));

select is((select machine_label from t_b1), 'Mașina 1, parter', 'book_laundry_slot returns the machine label');
select is(
  (select ends_at - starts_at from t_b1),
  interval '90 minutes',
  'booked slot lasts 90 minutes'
);

-- Second user trying the same slot -> slot_taken
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  'P0001',
  'slot_taken',
  'booking an already taken slot gives slot_taken'
);

-- RLS: demo.rezident2 does not see demo.rezident1's booking in laundry_bookings
select is_empty('select * from public.laundry_bookings', 'a resident cannot read someone else''s bookings');

-- Limit of 2 active future bookings per person
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temp table t_b2 as
select * from public.book_laundry_slot((select m1 from t_ctx), (select slot2 from t_ctx));

select is((select status from t_b2), 'active', 'second future booking succeeds');

select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot3 from t_ctx)),
  'P0001',
  'too_many_bookings',
  'a third active future booking gives too_many_bookings'
);

-- laundry_day privacy, states and DST ------------------------------------------------------------

select ok(
  pg_get_function_result('public.laundry_day(uuid, date)'::regprocedure) not like '%user_id%',
  'laundry_day() never exposes user_id'
);

-- As demo.rezident1: slot1 is 'mine' with booking_id
select results_eq(
  format(
    'select state, booking_id is not null from public.laundry_day(%L, %L) where machine_id = %L and starts_at = %L',
    (select dorm_id from t_ctx),
    (select tomorrow from t_ctx),
    (select m1 from t_ctx),
    (select slot1 from t_ctx)
  ),
  $$values ('mine'::text, true)$$,
  'caller sees their own booking as mine with booking_id'
);

-- Retired machine is excluded from laundry_day
select is_empty(
  format(
    'select * from public.laundry_day(%L, %L) where machine_id = %L',
    (select dorm_id from t_ctx),
    (select tomorrow from t_ctx),
    'd0000000-0000-4000-8000-000000000902'
  ),
  'retired machines are excluded from laundry_day'
);

-- As demo.rezident2: slot1 is 'booked' with booking_id = null
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  format(
    'select state, booking_id is null from public.laundry_day(%L, %L) where machine_id = %L and starts_at = %L',
    (select dorm_id from t_ctx),
    (select tomorrow from t_ctx),
    (select m1 from t_ctx),
    (select slot1 from t_ctx)
  ),
  $$values ('booked'::text, true)$$,
  'another resident sees the slot as booked with null booking_id'
);

-- Past day slots are all 'past'
select results_eq(
  format(
    'select distinct state from public.laundry_day(%L, %L)',
    (select dorm_id from t_ctx),
    ((now() at time zone 'Europe/Bucharest')::date - 1)
  ),
  array['past'],
  'slots in the past have state past'
);

-- DST change day: last Sunday of October 2026 (2026-10-25, EEST UTC+3 -> EET UTC+2 at 04:00)
-- 07:00 Bucharest on 2026-10-25 is 05:00Z; 20:30 is 18:30Z (10 slots per machine).
select results_eq(
  format(
    'select count(*)::int, min(starts_at), max(ends_at) from public.laundry_day(%L, %L) where machine_id = %L',
    (select dorm_id from t_ctx),
    date '2026-10-25',
    (select m1 from t_ctx)
  ),
  $$values (10, '2026-10-25 05:00:00+00'::timestamptz, '2026-10-25 20:00:00+00'::timestamptz)$$,
  'DST fallback day (2026-10-25) has 10 slots from 07:00 to 22:00 EET (UTC+2)'
);

-- Day before DST change (2026-10-24, EEST UTC+3): 07:00 Bucharest is 04:00Z
select results_eq(
  format(
    'select count(*)::int, min(starts_at), max(ends_at) from public.laundry_day(%L, %L) where machine_id = %L',
    (select dorm_id from t_ctx),
    date '2026-10-24',
    (select m1 from t_ctx)
  ),
  $$values (10, '2026-10-24 04:00:00+00'::timestamptz, '2026-10-24 19:00:00+00'::timestamptz)$$,
  'day before DST fallback (2026-10-24) has 10 slots from 07:00 to 22:00 EEST (UTC+3)'
);

-- cancel_laundry_booking -------------------------------------------------------------------------

-- demo.rezident2 cannot cancel demo.rezident1's booking
select throws_ok(
  format('select public.cancel_laundry_booking(%L)', (select id from t_b1)),
  'P0001',
  'not_found',
  'a user cannot cancel someone else''s booking'
);

-- Already started booking -> already_started
set local role postgres;
insert into public.laundry_bookings (id, machine_id, user_id, starts_at, ends_at) values
  ('c0000000-0000-4000-8000-000000000099', (select m1 from t_ctx),
   'a0000000-0000-4000-8000-000000000001', now() - interval '30 minutes', now() + interval '60 minutes');

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.cancel_laundry_booking('c0000000-0000-4000-8000-000000000099')$$,
  'P0001',
  'already_started',
  'a booking that has already started cannot be cancelled'
);

-- Cancelling own future booking frees the slot for someone else
select lives_ok(
  format('select public.cancel_laundry_booking(%L)', (select id from t_b1)),
  'a user can cancel their own future booking'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  'a cancelled slot can be booked again by someone else'
);

-- leave_dorm_room() cancels future active bookings -----------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok('select public.leave_dorm_room()', 'demo.rezident1 leaves their room');

-- demo.rezident1's remaining future booking (t_b2) is now cancelled, so demo.rezident2 can book slot2
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select lives_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot2 from t_ctx)),
  'leaving a dorm room cancels future active bookings and frees their slots'
);

select * from finish();

rollback;
