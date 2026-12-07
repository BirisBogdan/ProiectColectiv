-- TODO-57: pgTAP tests for the reminder columns of laundry_bookings and set_laundry_reminder.

begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

create temp table t_ctx as
select
  (select id from public.laundry_machines where label = 'Mașina 1, parter') as m1,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '07:00') at time zone 'Europe/Bucharest' as slot1,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '08:30') at time zone 'Europe/Bucharest' as slot2;

grant select on t_ctx to anon, authenticated;

select has_column('public', 'laundry_bookings', 'remind', 'laundry_bookings has remind');
select has_column('public', 'laundry_bookings', 'reminder_sent_at', 'laundry_bookings has reminder_sent_at');

-- A booking made through book_laundry_slot wants a reminder by default and has none sent yet.
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temp table t_booking as
select id from public.book_laundry_slot((select m1 from t_ctx), (select slot1 from t_ctx));
grant select on t_booking to anon, authenticated;

select results_eq(
  $$select remind, reminder_sent_at is null from public.laundry_bookings where id = (select id from t_booking)$$,
  $$values (true, true)$$,
  'a new booking has remind = true and no reminder sent'
);

select lives_ok(
  $$select public.set_laundry_reminder((select id from t_booking), false)$$,
  'the owner can turn the reminder off'
);

select results_eq(
  $$select remind from public.laundry_bookings where id = (select id from t_booking)$$,
  array[false],
  'the reminder is off'
);

select lives_ok(
  $$select public.set_laundry_reminder((select id from t_booking), true)$$,
  'the owner can turn the reminder back on'
);

select throws_ok(
  $$select public.set_laundry_reminder((select id from t_booking), null)$$,
  'P0001',
  'not_found',
  'a null choice is refused'
);

-- Another student cannot change it.
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  $$select public.set_laundry_reminder((select id from t_booking), false)$$,
  'P0001',
  'not_found',
  'someone else cannot change the reminder of a booking'
);

-- A cancelled booking cannot be changed.
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select public.cancel_laundry_booking((select id from t_booking));

select throws_ok(
  $$select public.set_laundry_reminder((select id from t_booking), false)$$,
  'P0001',
  'not_found',
  'a cancelled booking cannot be changed'
);

-- A booking that already started cannot be changed.
set local role postgres;
insert into public.laundry_bookings (id, machine_id, user_id, starts_at, ends_at)
values (
  'c0000000-0000-4000-8000-000000000a01',
  (select m1 from t_ctx),
  'a0000000-0000-4000-8000-000000000001',
  now() - interval '10 minutes',
  now() + interval '80 minutes'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.set_laundry_reminder('c0000000-0000-4000-8000-000000000a01', false)$$,
  'P0001',
  'not_found',
  'a booking that already started cannot be changed'
);

-- Permissions: anon is refused, and there is still no direct update.
set local role anon;
select throws_ok(
  $$select public.set_laundry_reminder('c0000000-0000-4000-8000-000000000a01', false)$$,
  '42501',
  null,
  'anon cannot call set_laundry_reminder'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$update public.laundry_bookings set remind = false where id = 'c0000000-0000-4000-8000-000000000a01'$$,
  '42501',
  null,
  'authenticated cannot update laundry_bookings directly'
);

select * from finish();
rollback;
