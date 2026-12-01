-- TODO-27: pgTAP tests for schedule_import_batches, activate_schedule_batch and
-- reject_schedule_batch. The seed has one active demo batch for FMI (8 rows) and one for FSEGA (2 rows).

begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

-- RLS: clients may read the batches, never write them, never call the functions
set local role anon;

select is_empty(
  'select * from public.schedule_import_batches',
  'anon cannot read schedule_import_batches'
);

select throws_ok(
  $$insert into public.schedule_import_batches (faculty_id, row_count, status) values ('FMI', 1, 'pending')$$,
  '42501',
  null,
  'anon cannot insert a batch'
);

set local role authenticated;

select isnt_empty(
  'select * from public.schedule_import_batches',
  'authenticated can read schedule_import_batches'
);

select throws_ok(
  $$insert into public.schedule_import_batches (faculty_id, row_count, status) values ('FMI', 1, 'pending')$$,
  '42501',
  null,
  'authenticated cannot insert a batch'
);

select throws_ok(
  $$select public.activate_schedule_batch('FMI', '[]'::jsonb)$$,
  '42501',
  null,
  'authenticated cannot call activate_schedule_batch'
);

select throws_ok(
  $$select public.reject_schedule_batch('FMI', 1, 'x')$$,
  '42501',
  null,
  'authenticated cannot call reject_schedule_batch'
);

reset role;

select ok(
  has_function_privilege('service_role', 'public.activate_schedule_batch(text, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.reject_schedule_batch(text, integer, text)', 'execute'),
  'service_role can call both functions'
);

select ok(
  not has_function_privilege('anon', 'public.activate_schedule_batch(text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.reject_schedule_batch(text, integer, text)', 'execute'),
  'anon can call neither function'
);

-- Constraints
select throws_ok(
  $$insert into public.schedule_import_batches (faculty_id, row_count, status) values ('FMI', 1, 'active')$$,
  '23505',
  null,
  'a faculty cannot have two active batches'
);

select throws_ok(
  $$insert into public.schedule_import_batches (faculty_id, row_count, status) values ('FMI', 1, 'rejected')$$,
  '23514',
  null,
  'a rejected batch needs a reason'
);

-- The demo batches from seed.sql, before any import
create temporary table ctx on commit drop as
select
  (select id from public.schedule_import_batches where faculty_id = 'FMI' and status = 'active') as old_fmi,
  (select id from public.schedule_import_batches where faculty_id = 'FSEGA' and status = 'active') as old_fsega;

select results_eq(
  $$select count(*)::int from public.room_schedule where batch_id = (select old_fmi from ctx)$$,
  array[8],
  'the demo FMI batch owns its 8 rows'
);

-- schedule_import_state: what the importer reads before it writes
select ok(
  has_function_privilege('service_role', 'public.schedule_import_state(text)', 'execute')
    and not has_function_privilege('anon', 'public.schedule_import_state(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.schedule_import_state(text)', 'execute'),
  'only service_role can call schedule_import_state'
);

select results_eq(
  $$select public.schedule_import_state('FMI')->>'active_row_count'$$,
  array['8'],
  'the state gives the rows of the active FMI batch'
);

select ok(
  (public.schedule_import_state('FMI')->'room_codes') @> '["C510", "Gamma", "5/I"]'::jsonb,
  'the state lists the room codes that exist'
);

select results_eq(
  $$select public.schedule_import_state('XYZ')->>'active_row_count'$$,
  array['0'],
  'a faculty without an active batch has 0 rows'
);

-- activate_schedule_batch: the checks passed, the new batch replaces the old one
create temporary table res on commit drop as
select public.activate_schedule_batch(
  'FMI',
  $j$[
    {"room_code": "C510", "day": 1, "start_time": "10:00", "end_time": "12:00", "subject": "Baze de date", "group_name": "Seminar 211", "parity": "all"},
    {"room_code": "C512", "day": 1, "start_time": "14:00", "end_time": "16:00", "subject": "Sisteme de operare", "group_name": "Seminar 222", "parity": "odd"}
  ]$j$::jsonb
) as id;

select results_eq(
  $$select count(*)::int from public.schedule_import_batches where faculty_id = 'FMI' and status = 'active'$$,
  array[1],
  'FMI has exactly one active batch'
);

select ok(
  (select id from res) = (select id from public.schedule_import_batches where faculty_id = 'FMI' and status = 'active'),
  'the new batch is the active one'
);

select results_eq(
  $$select row_count from public.schedule_import_batches where id = (select id from res)$$,
  array[2],
  'the new batch records its row count'
);

select results_eq(
  $$select status, reason like 'replaced by batch %' from public.schedule_import_batches where id = (select old_fmi from ctx)$$,
  $$values ('rejected'::text, true)$$,
  'the old FMI batch is rejected, with the reason that it was replaced'
);

select results_eq(
  $$select count(*)::int from public.room_schedule where batch_id = (select old_fmi from ctx)$$,
  array[0],
  'the rows of the old FMI batch are gone'
);

select results_eq(
  $$select room_id from public.room_schedule where batch_id = (select id from res) order by room_id$$,
  array['c-510', 'c-512'],
  'the new rows point at the rooms found by their code'
);

select results_eq(
  $$select count(*)::int from public.room_schedule$$,
  array[4],
  'room_schedule holds the 2 new FMI rows and the 2 untouched FSEGA rows'
);

select results_eq(
  $$select status from public.schedule_import_batches where id = (select old_fsega from ctx)$$,
  array['active'],
  'the FSEGA batch is not touched by an FMI import'
);

select results_eq(
  $$select status, until from public.room_status('c-510', '2026-11-02T10:30:00+02:00'::timestamptz)$$,
  $$values ('occupied'::text, '12:00'::text)$$,
  'room_status uses the rows of the new batch'
);

select results_eq(
  $$select status, until from public.room_status('c-512', '2026-11-02T14:30:00+02:00'::timestamptz)$$,
  $$values ('free'::text, null::text)$$,
  'the parity of the imported row is kept: an odd-week class does not occupy the room in week 6'
);

-- A failed activation changes nothing
select throws_like(
  $$select public.activate_schedule_batch('FMI', '[{"room_code": "ZZZ", "day": 1, "start_time": "10:00", "end_time": "12:00", "subject": "x", "group_name": "y", "parity": "all"}]'::jsonb)$$,
  '%ZZZ%',
  'an unknown room code is refused and named in the error'
);

select throws_like(
  $$select public.activate_schedule_batch('FMI', '[]'::jsonb)$$,
  '%at least one row%',
  'an empty batch is refused'
);

select results_eq(
  $$select count(*)::int from public.schedule_import_batches where faculty_id = 'FMI'$$,
  array[2],
  'the refused calls left no batch behind (the demo one and the new one)'
);

select ok(
  (select id from res) = (select id from public.schedule_import_batches where faculty_id = 'FMI' and status = 'active'),
  'after the refused calls the new batch is still the active one'
);

-- reject_schedule_batch: the checks failed, the active batch stays
create temporary table res2 on commit drop as
select public.reject_schedule_batch('FMI', 3, 'only 3 rows, below 70% of the active batch (2)') as id;

select results_eq(
  $$select status, reason, row_count from public.schedule_import_batches where id = (select id from res2)$$,
  $$values ('rejected'::text, 'only 3 rows, below 70% of the active batch (2)'::text, 3)$$,
  'a rejected batch is recorded with its reason and row count'
);

select results_eq(
  $$select count(*)::int from public.room_schedule where batch_id = (select id from res2)$$,
  array[0],
  'a rejected batch has no rows in room_schedule'
);

select ok(
  (select id from res) = (select id from public.schedule_import_batches where faculty_id = 'FMI' and status = 'active'),
  'a rejected batch does not touch the active one'
);

select results_eq(
  $$select count(*)::int from public.room_schedule$$,
  array[4],
  'the timetable is unchanged by a rejected batch'
);

select throws_like(
  $$select public.reject_schedule_batch('FMI', 3, '  ')$$,
  '%needs a reason%',
  'a rejected batch without a reason is refused'
);

select * from finish();

rollback;
