-- TODO-45: pgTAP tests for laundry_machine_issues and the machine status functions:
-- RLS, report_machine_issue, the 3-reports "Posibil defectă" warning in laundry_day(),
-- set_machine_status cancelling future bookings, count_future_bookings, the trigger that keeps
-- bookings off a broken machine, and add/rename_laundry_machine.

begin;

create extension if not exists pgtap with schema extensions;

select plan(57);

-- Setup (as postgres) ----------------------------------------------------------------------------
-- Demo users from seed.sql: rezident1 (...01) and rezident2 (...02) in room 101, demo.admin
-- (...03) in room 204 and dorm_admin of the demo dorm.

insert into auth.users (id, aud, role, email) values
  ('b0000000-0000-4000-8000-000000000041', 'authenticated', 'authenticated', 'strain.masini@stud.ubbcluj.ro'),
  ('b0000000-0000-4000-8000-000000000042', 'authenticated', 'authenticated', 'admin.altcamin@stud.ubbcluj.ro');

insert into public.dorms (id, slug, name, campus) values
  ('d0000000-0000-4000-8000-0000000000b1', 'economica-test45', 'Alt cămin, test', 'economica');
insert into public.laundry_machines (id, dorm_id, label, kind) values
  ('d0000000-0000-4000-8000-0000000000b2', 'd0000000-0000-4000-8000-0000000000b1', 'Mașina altui cămin', 'washer');
insert into public.user_roles (user_id, role, dorm_id) values
  ('b0000000-0000-4000-8000-000000000042', 'dorm_admin', 'd0000000-0000-4000-8000-0000000000b1');

create temp table t_ctx as
select
  'd0000000-0000-4000-8000-000000000001'::uuid as dorm_id,
  (select id from public.laundry_machines where label = 'Mașina 1, parter') as m1,
  (select id from public.laundry_machines where label = 'Mașina 2, parter') as m2,
  (select id from public.laundry_machines where label = 'Mașina 3, etajul 1') as m3,
  'd0000000-0000-4000-8000-0000000000b2'::uuid as other_machine,
  ((now() at time zone 'Europe/Bucharest')::date + 1) as tomorrow,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '07:00') at time zone 'Europe/Bucharest' as slot1,
  (((now() at time zone 'Europe/Bucharest')::date + 1) + time '10:00') at time zone 'Europe/Bucharest' as slot3,
  (((now() at time zone 'Europe/Bucharest')::date - 1) + time '07:00') at time zone 'Europe/Bucharest' as past_slot;

grant select on t_ctx to anon, authenticated;

-- Whether laundry_day() flags a machine, as the given user (tomorrow's grid).
create function pg_temp.possibly_broken(p_machine uuid) returns boolean
language sql as $$
  select bool_or(d.possibly_broken)
  from public.laundry_day((select dorm_id from t_ctx), (select tomorrow from t_ctx)) d
  where d.machine_id = p_machine
$$;
grant execute on function pg_temp.possibly_broken(uuid) to authenticated;

-- RLS and privileges -----------------------------------------------------------------------------

select results_eq(
  $$select count(*)::int from pg_class where oid = 'public.laundry_machine_issues'::regclass and relrowsecurity$$,
  array[1],
  'RLS is enabled on laundry_machine_issues'
);

set local role anon;

select is_empty('select * from public.laundry_machine_issues', 'anon cannot read machine issues');
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'not_working'),
  '42501', null, 'anon cannot call report_machine_issue'
);
select throws_ok(
  format('select public.set_machine_status(%L, %L)', (select m1 from t_ctx), 'out_of_order'),
  '42501', null, 'anon cannot call set_machine_status'
);
select throws_ok(
  format('select public.count_future_bookings(%L)', (select m1 from t_ctx)),
  '42501', null, 'anon cannot call count_future_bookings'
);
select throws_ok(
  $$select public.add_laundry_machine('Mașina nouă', 'washer')$$,
  '42501', null, 'anon cannot call add_laundry_machine'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  format(
    'insert into public.laundry_machine_issues (machine_id, user_id, kind) values (%L, %L, %L)',
    (select m1 from t_ctx), 'a0000000-0000-4000-8000-000000000001', 'not_working'
  ),
  '42501', null, 'a student cannot insert an issue directly'
);
select throws_ok(
  format('update public.laundry_machines set status = %L where id = %L', 'out_of_order', (select m1 from t_ctx)),
  '42501', null, 'a student cannot change a machine directly'
);

-- Reporting ---------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000041", "role": "authenticated"}';
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'not_working'),
  'P0001', 'not_member', 'a stranger cannot report a machine'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select other_machine from t_ctx), 'not_working'),
  'P0001', 'not_member', 'a student cannot report a machine of another dorm'
);
select lives_ok(
  format('select public.report_machine_issue(%L, %L, %L)', (select m1 from t_ctx), 'not_working', '  Nu pornește  '),
  'a member reports a machine'
);
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'leaking'),
  'P0001', 'already_reported', 'at most one open report per person and machine'
);
select lives_ok(
  format('select public.report_machine_issue(%L, %L)', (select m2 from t_ctx), 'door_stuck'),
  'the same person may report another machine'
);
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select m3 from t_ctx), 'exploded'),
  '23514', null, 'an unknown kind is refused'
);
select throws_ok(
  format('select public.report_machine_issue(%L, %L, %L)', (select m3 from t_ctx), 'other', repeat('x', 301)),
  '23514', null, 'a note over 300 characters is refused'
);
select results_eq(
  $$select note from public.laundry_machine_issues where kind = 'not_working'$$,
  array['Nu pornește'],
  'a student reads their own report, with the note trimmed'
);
select is(pg_temp.possibly_broken((select m1 from t_ctx)), false, 'one report does not flag a machine');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is_empty(
  'select * from public.laundry_machine_issues',
  'a student cannot read a roommate''s reports'
);
select lives_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'not_working'),
  'a second person reports the same machine'
);
select is(pg_temp.possibly_broken((select m1 from t_ctx)), false, 'two reports do not flag a machine');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'not_working'),
  'a third person reports the same machine'
);
select is(pg_temp.possibly_broken((select m1 from t_ctx)), true, 'three people in 24 hours flag the machine');
select is(pg_temp.possibly_broken((select m2 from t_ctx)), false, 'other machines are not flagged');
select results_eq(
  format('select count(*)::int from public.laundry_machine_issues where machine_id = %L', (select m1 from t_ctx)),
  array[3],
  'the dorm_admin reads every report on their dorm''s machines'
);

set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000042", "role": "authenticated"}';
select is_empty(
  'select * from public.laundry_machine_issues',
  'the dorm_admin of another dorm reads none of them'
);

-- Reports older than 24 hours do not count.
set local role postgres;
update public.laundry_machine_issues
set created_at = now() - interval '25 hours'
where user_id = 'a0000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(pg_temp.possibly_broken((select m1 from t_ctx)), false, 'a report older than 24 hours does not count');
set local role postgres;
update public.laundry_machine_issues
set created_at = now()
where user_id = 'a0000000-0000-4000-8000-000000000003';
set local role authenticated;

-- A flagged machine stays bookable: one person alone cannot block it.
select lives_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  'a machine flagged "Posibil defectă" can still be booked'
);

-- Status changes ---------------------------------------------------------------------------------

set local role postgres;
-- rezident2: a booking that already happened and one tomorrow on machine 1, one on machine 3.
insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at) values
  ((select m1 from t_ctx), 'a0000000-0000-4000-8000-000000000002', (select past_slot from t_ctx), (select past_slot + interval '90 minutes' from t_ctx)),
  ((select m1 from t_ctx), 'a0000000-0000-4000-8000-000000000002', (select slot3 from t_ctx), (select slot3 + interval '90 minutes' from t_ctx)),
  ((select m3 from t_ctx), 'a0000000-0000-4000-8000-000000000002', (select slot3 from t_ctx), (select slot3 + interval '90 minutes' from t_ctx));
set local role authenticated;

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  format('select public.set_machine_status(%L, %L)', (select m1 from t_ctx), 'out_of_order'),
  'P0001', 'not_dorm_admin', 'a student cannot change a machine''s status'
);
select throws_ok(
  format('select public.count_future_bookings(%L)', (select m1 from t_ctx)),
  'P0001', 'not_dorm_admin', 'a student cannot count a machine''s bookings'
);

set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000042", "role": "authenticated"}';
select throws_ok(
  format('select public.set_machine_status(%L, %L)', (select m1 from t_ctx), 'out_of_order'),
  'P0001', 'not_dorm_admin', 'the dorm_admin of another dorm cannot change it'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(
  public.count_future_bookings((select m1 from t_ctx)), 2,
  'count_future_bookings counts the future active bookings, not the past one'
);
select throws_ok(
  format('select public.set_machine_status(%L, %L)', (select m1 from t_ctx), 'broken'),
  'P0001', 'invalid_status', 'an unknown status is refused'
);
select is(
  public.set_machine_status((select m1 from t_ctx), 'out_of_order'), 2,
  'out_of_order cancels the 2 future bookings and says so'
);

set local role postgres;
select results_eq(
  format(
    $$select status || ':' || coalesce(cancel_reason, '-') from public.laundry_bookings
      where machine_id = %L order by starts_at$$,
    (select m1 from t_ctx)
  ),
  array['active:-', 'cancelled:machine_out_of_order', 'cancelled:machine_out_of_order'],
  'the past booking is left alone, the future ones are cancelled with the reason'
);
select throws_ok(
  format(
    'insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at) values (%L, %L, %L, %L)',
    (select m1 from t_ctx), 'a0000000-0000-4000-8000-000000000002',
    (select slot1 + interval '3 hours' from t_ctx), (select slot1 + interval '270 minutes' from t_ctx)
  ),
  'P0001', 'machine_unavailable',
  'no active booking on a machine out of order, even for postgres/service_role'
);
set local role authenticated;

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  format('select * from public.book_laundry_slot(%L, %L)', (select m1 from t_ctx), (select slot1 from t_ctx)),
  'P0001', 'machine_unavailable', 'a student cannot book a machine out of order'
);
select results_eq(
  format(
    'select status || '':'' || cancel_reason from public.laundry_bookings where machine_id = %L',
    (select m1 from t_ctx)
  ),
  array['cancelled:machine_out_of_order'],
  'the owner sees their booking cancelled, with the reason'
);
select is(
  pg_temp.possibly_broken((select m1 from t_ctx)), false,
  'a machine out of order is not also "Posibil defectă"'
);
select results_eq(
  format(
    'select distinct machine_status from public.laundry_day(%L, %L) where machine_id = %L',
    (select dorm_id from t_ctx), (select tomorrow from t_ctx), (select m1 from t_ctx)
  ),
  array['out_of_order'],
  'laundry_day shows the machine as out of order'
);

-- Back to working: the open reports are closed, the warning goes away, people can report again.
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(
  public.set_machine_status((select m1 from t_ctx), 'working'), 0,
  'back to working cancels nothing'
);
select results_eq(
  format(
    'select count(*)::int from public.laundry_machine_issues where machine_id = %L and resolved_at is null',
    (select m1 from t_ctx)
  ),
  array[0],
  'back to working closes the machine''s open reports'
);
select results_eq(
  format(
    'select count(*)::int from public.laundry_machine_issues where machine_id = %L and resolved_at is null',
    (select m2 from t_ctx)
  ),
  array[1],
  'reports on other machines stay open'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select lives_ok(
  format('select public.report_machine_issue(%L, %L)', (select m1 from t_ctx), 'not_working'),
  'after a fix, the same person can report the machine again'
);

-- Retired: future bookings cancelled, the machine leaves the grid and cannot be reported.
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(
  public.set_machine_status((select m3 from t_ctx), 'retired'), 1,
  'retired cancels the machine''s future booking'
);
select is_empty(
  format(
    'select * from public.laundry_day(%L, %L) where machine_id = %L',
    (select dorm_id from t_ctx), (select tomorrow from t_ctx), (select m3 from t_ctx)
  ),
  'a retired machine is not in laundry_day'
);
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  format('select public.report_machine_issue(%L, %L)', (select m3 from t_ctx), 'other'),
  'P0001', 'not_member', 'a retired machine cannot be reported'
);

-- The machine list ------------------------------------------------------------------------------

select throws_ok(
  $$select public.add_laundry_machine('Mașina 4', 'washer')$$,
  'P0001', 'not_dorm_admin', 'a student cannot add a machine'
);
select throws_ok(
  format('select public.rename_laundry_machine(%L, %L)', (select m1 from t_ctx), 'Mașina mea'),
  'P0001', 'not_dorm_admin', 'a student cannot rename a machine'
);

set local request.jwt.claims = '{"sub": "b0000000-0000-4000-8000-000000000042", "role": "authenticated"}';
select throws_ok(
  format('select public.add_laundry_machine(%L, %L, %L)', 'Mașina 4', 'washer', (select dorm_id from t_ctx)),
  'P0001', 'not_dorm_admin', 'the dorm_admin of another dorm cannot add a machine here'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select lives_ok(
  $$select public.add_laundry_machine('  Mașina 4, etajul 2 ', 'washer')$$,
  'the dorm_admin adds a machine to their dorm'
);
select throws_ok(
  $$select public.add_laundry_machine('Mașina 4, etajul 2', 'dryer')$$,
  'P0001', 'label_taken', 'two machines of a dorm cannot share a label'
);
select throws_ok(
  $$select public.add_laundry_machine('   ', 'washer')$$,
  'P0001', 'invalid_label', 'an empty label is refused'
);
select throws_ok(
  $$select public.add_laundry_machine('Mașina 5', 'oven')$$,
  'P0001', 'invalid_kind', 'an unknown kind is refused'
);
select throws_ok(
  format('select public.rename_laundry_machine(%L, %L)', (select m1 from t_ctx), 'Mașina 2, parter'),
  'P0001', 'label_taken', 'a rename cannot take another machine''s label'
);
select lives_ok(
  format('select public.rename_laundry_machine(%L, %L)', (select m1 from t_ctx), 'Mașina 1, lângă scări'),
  'the dorm_admin renames a machine'
);

set local role postgres;
select results_eq(
  $$select label || ':' || kind || ':' || status from public.laundry_machines
    where dorm_id = 'd0000000-0000-4000-8000-000000000001' and label in ('Mașina 4, etajul 2', 'Mașina 1, lângă scări')
    order by label$$,
  array['Mașina 1, lângă scări:washer:working', 'Mașina 4, etajul 2:washer:working'],
  'the new machine is working, with its label trimmed, and the rename is kept'
);

select ok(
  pg_get_function_result('public.laundry_day(uuid, date)'::regprocedure) like '%possibly_broken boolean%'
    and pg_get_function_result('public.laundry_day(uuid, date)'::regprocedure) not like '%user_id%',
  'laundry_day() has possibly_broken and still never exposes user_id'
);

select * from finish();
rollback;
