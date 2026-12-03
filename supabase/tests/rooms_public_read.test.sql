-- TODO-31: pgTAP tests for the public read of the catalog and the two functions the app reads:
-- rooms_with_status (same answers as room_status) and room_day_entries (same rules as
-- entriesToday in apps/web/features/rooms/server/calendar.ts). Uses the demo seed.
-- Demo periods: 2026-09-28 .. 2026-12-20 and 2027-01-04 .. 2027-01-17; 2026-11-02 is a Monday
-- in teaching week 6 (even). Romania is on winter time (UTC+2) in November.

begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- 1-6: anon reads the public tables and calls the functions, but still cannot write -----------
set local role anon;

select results_eq(
  'select count(*)::int from public.rooms',
  array[9],
  'anon reads every seeded room'
);

select isnt_empty(
  'select * from public.buildings',
  'anon reads buildings'
);

select is_empty(
  'select * from public.schedule_import_batches',
  'anon still cannot read schedule_import_batches'
);

select throws_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity) values ('x-1', 'fsega', 'X1', 1, 10)$$,
  '42501',
  null,
  'anon still cannot insert into rooms'
);

update public.rooms set capacity = 1 where id = 'c-510';

select ok(
  has_function_privilege('anon', 'public.rooms_with_status(timestamptz, text)', 'execute')
    and has_function_privilege('anon', 'public.room_day_entries(timestamptz, text)', 'execute'),
  'anon may call rooms_with_status and room_day_entries'
);

set local role postgres;

select results_eq(
  $$select capacity from public.rooms where id = 'c-510'$$,
  array[40],
  'an update by anon changes nothing (no write policy)'
);

-- 7-13: rooms_with_status -----------------------------------------------------------------------
set local role anon;

select results_eq(
  $$select count(*)::int from public.rooms_with_status('2026-11-02 10:30+02')$$,
  array[9],
  'rooms_with_status returns every room'
);

select results_eq(
  $$select id, status, until from public.rooms_with_status('2026-11-02 10:30+02') order by id$$,
  $$select r.id, s.status, s.until
    from public.rooms r, public.room_status(r.id, '2026-11-02 10:30+02') s
    order by r.id$$,
  'Monday 10:30: rooms_with_status = room_status for every room'
);

select results_eq(
  $$select id, status, until from public.rooms_with_status('2026-11-05 12:30+02') order by id$$,
  $$select r.id, s.status, s.until
    from public.rooms r, public.room_status(r.id, '2026-11-05 12:30+02') s
    order by r.id$$,
  'Thursday 12:30, even week: rooms_with_status = room_status for every room'
);

select results_eq(
  $$select status, until from public.rooms_with_status('2026-11-02 10:30+02', 'c-510')$$,
  $$values ('occupied'::text, '16:00'::text)$$,
  'one room: c-510 on Monday 10:30 is occupied until 16:00 (back-to-back classes)'
);

select results_eq(
  $$select building_name, code from public.rooms_with_status('2026-11-02 10:30+02', 's-12')$$,
  $$values ('FSEGA'::text, 'S12'::text)$$,
  'one room: the building name comes with it'
);

select is_empty(
  $$select * from public.rooms_with_status('2026-11-02 10:30+02', 'nu-exista')$$,
  'an unknown room id gives no row'
);

select is_empty(
  $$select * from public.rooms_with_status('2026-12-24 12:00+02') where status <> 'unknown'$$,
  '24 December (holiday): every room is unknown, never free'
);

-- 14: null capacity and floor (not checked yet, TODO-28) stay null -----------------------------
set local role postgres;
insert into public.rooms (id, building_id, code, floor, capacity) values ('c-036', 'fsega', 'C036', null, null);
set local role anon;

select results_eq(
  $$select floor, capacity, status from public.rooms_with_status('2026-11-02 10:30+02', 'c-036')$$,
  $$values (null::int, null::int, 'free'::text)$$,
  'a room not checked yet keeps floor and capacity null'
);

-- 15-22: room_day_entries -----------------------------------------------------------------------
select results_eq(
  $$select start_time, end_time from public.room_day_entries('2026-11-02 10:30+02', 'c-510')$$,
  $$values ('08:00'::text, '10:00'::text), ('10:00', '12:00'), ('12:00', '14:00'), ('14:00', '16:00')$$,
  'Monday, c-510: its four classes, sorted, as HH:MM'
);

select results_eq(
  $$select room_id, count(*)::int from public.room_day_entries('2026-11-02 10:30+02') group by room_id order by room_id$$,
  $$values ('c-510'::text, 4), ('c-512', 2)$$,
  'Monday, every room: only the rooms with classes that day'
);

select results_eq(
  $$select day, subject, group_name from public.room_day_entries('2026-11-02 10:30+02', 'c-512') limit 1$$,
  $$values (1::smallint, 'Baze de date'::text, 'Seminar 221'::text)$$,
  'day, subject and group come with every row'
);

select results_eq(
  $$select count(*)::int from public.room_day_entries('2026-11-05 10:00+02', 'gamma')$$,
  array[2],
  'Thursday of week 6 (even): gamma has its every-week class and its even-week class'
);

select results_eq(
  $$select start_time, parity from public.room_day_entries('2026-11-12 10:00+02', 'gamma')$$,
  $$values ('08:00'::text, 'all'::text)$$,
  'Thursday of week 7 (odd): the even-week class is left out'
);

select results_eq(
  $$select count(*)::int from public.room_day_entries('2026-11-01 22:30+00', 'c-510')$$,
  array[4],
  'Sunday 22:30 UTC is Monday 00:30 in Romania: Monday''s classes'
);

select is_empty(
  $$select * from public.room_day_entries('2026-12-24 10:00+02')$$,
  '24 December (holiday): no classes at all'
);

select is_empty(
  $$select * from public.room_day_entries('2026-11-07 10:00+02')$$,
  'Saturday: no classes in the demo timetable'
);

select * from finish();

rollback;
