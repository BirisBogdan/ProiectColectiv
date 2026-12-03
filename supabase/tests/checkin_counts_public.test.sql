-- TODO-34: pgTAP tests for what the app does with the anon key: check in, read the counts,
-- check out. Uses the demo seed.

begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

set local role anon;

select results_eq(
  $$select active_count from public.room_checkin_counts where room_id = 'c-512'$$,
  array[0],
  'anon reads room_checkin_counts: an empty room is 0'
);

create temporary table made on commit drop as
select * from public.checkin_room('c-512');

select results_eq(
  'select count(*)::int from made',
  array[1],
  'anon checks in (checkin_room returns the new check-in)'
);

select results_eq(
  $$select active_count from public.room_checkin_counts where room_id = 'c-512'$$,
  array[1],
  'the check-in shows in the count anon reads'
);

select results_eq(
  $$select count(*)::int from public.room_checkin_counts where active_count > 0$$,
  array[1],
  'only that room has people in it (the filter the app uses)'
);

select is_empty(
  'select * from public.room_checkins',
  'anon still cannot read room_checkins (who checked in where)'
);

select throws_ok(
  $$select * from public.checkin_room('nu-exista')$$,
  'P0002',
  'Room not found',
  'an unknown room raises P0002, which the app turns into 404'
);

select ok(
  public.checkout((select id from made)),
  'anon checks out its anonymous check-in'
);

select results_eq(
  $$select active_count from public.room_checkin_counts where room_id = 'c-512'$$,
  array[0],
  'after check-out the count is 0 again'
);

select * from finish();

rollback;
