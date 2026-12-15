-- TODO-62: pgTAP tests for delete_my_account, my_report_photo_paths and the guard that keeps the
-- function complete. Uses seed.sql: demo.rezident1 (a...01) and demo.rezident2 (a...02) share
-- room 101, with a 25 lei expense paid by rezident1 for both; demo.admin (a...03) is the
-- dorm_admin; demo.coleg3 (a...07) lives in room 202. rezident1 is the one who leaves.
--
-- The guard: user_id_columns lists every column of a public table that holds a user id (a foreign
-- key to auth.users or profiles, or a uuid column with a user-like name). The first test fails
-- when a column appears that is not in the handled list below: add it to delete_my_account()
-- (migration delete_my_account), then here, then give rezident1 a row in it in the setup, so the
-- "every handled column had a row" test keeps proving that the function really empties it.

begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

-- The columns that hold a user id ---------------------------------------------------------------

create temporary view user_id_columns as
select c.relname::text as table_name, a.attname::text as column_name
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and a.attnum > 0
  and not a.attisdropped
  and (
    exists (
      select 1
      from pg_constraint k
      where k.contype = 'f'
        and k.conrelid = c.oid
        and a.attnum = any (k.conkey)
        and k.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
    )
    or (
      a.atttypid = 'uuid'::regtype
      and (
        a.attname ~ '(^|_)(user|users|author|reporter|requester|lender|borrower|owner|creator|sender|recipient)(_|$)'
        or a.attname in ('created_by', 'updated_by', 'deleted_by', 'paid_by', 'assigned_to')
      )
    )
  );

-- What delete_my_account() does with each of them.
create temporary table handled_columns (table_name text, column_name text, action text) on commit drop;
insert into handled_columns values
  ('announcements', 'author_id', 'anonymise'),        -- official ones; the others are deleted
  ('consents', 'user_id', 'delete'),
  ('dorm_invites', 'created_by', 'delete'),
  ('dorm_members', 'user_id', 'delete'),
  ('expense_splits', 'user_id', 'anonymise'),
  ('expenses', 'created_by', 'anonymise'),
  ('expenses', 'paid_by', 'anonymise'),
  ('laundry_bookings', 'user_id', 'delete'),
  ('laundry_machine_issues', 'user_id', 'delete'),
  ('loan_requests', 'lender_id', 'delete'),
  ('loan_requests', 'requester_id', 'delete'),
  ('maintenance_reports', 'user_id', 'anonymise'),
  ('profiles', 'id', 'delete'),
  ('room_checkins', 'user_id', 'delete'),
  ('room_reports', 'user_id', 'delete'),
  ('room_requests', 'decided_by', 'anonymise'),
  ('room_requests', 'requested_by', 'delete'),
  ('settlements', 'from_user', 'anonymise'),
  ('settlements', 'to_user', 'anonymise'),
  ('user_roles', 'user_id', 'delete');

select set_eq(
  'select table_name, column_name from user_id_columns',
  'select table_name, column_name from handled_columns',
  'every column holding a user id is handled by delete_my_account() (add a new one there and here)'
);

-- The guard catches a new table: a probe with a user_id, and one with a foreign key under
-- another name, both show up as unhandled.
create table public.account_deletion_probe (
  id integer primary key,
  user_id uuid,
  owner_ref uuid references auth.users (id)
);
select set_eq(
  $$select table_name, column_name from user_id_columns
    except select table_name, column_name from handled_columns$$,
  $$values ('account_deletion_probe'::text, 'user_id'::text), ('account_deletion_probe', 'owner_ref')$$,
  'a new table with a user_id column, or a foreign key to auth.users, makes the guard fail'
);
drop table public.account_deletion_probe;

-- Which handled columns hold a given id. Run as the test owner, past RLS.
create function pg_temp.columns_holding(p_id uuid)
returns table (table_name text, column_name text)
language plpgsql
as $$
declare
  r record;
  n bigint;
begin
  for r in select h.table_name, h.column_name from handled_columns h loop
    execute format('select count(*) from public.%I where %I = $1', r.table_name, r.column_name)
      into n using p_id;
    if n > 0 then
      table_name := r.table_name;
      column_name := r.column_name;
      return next;
    end if;
  end loop;
end;
$$;

-- Setup: rezident1 gets a row in every handled column ------------------------------------------

insert into public.user_roles (user_id, role, dorm_id) values
  ('a0000000-0000-4000-8000-000000000001', 'admin', null);
insert into public.dorm_invites (dorm_room_id, code, created_by, max_uses) values
  ('d0000000-0000-4000-8000-000000000101', 'STERGE62', 'a0000000-0000-4000-8000-000000000001', 1);
insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
select m.id, 'a0000000-0000-4000-8000-000000000001',
       date_trunc('hour', now()) + interval '2 days',
       date_trunc('hour', now()) + interval '2 days 2 hours'
from public.laundry_machines m
where m.label = 'Mașina 1, parter';
insert into public.laundry_machine_issues (machine_id, user_id, kind)
select m.id, 'a0000000-0000-4000-8000-000000000001', 'leaking'
from public.laundry_machines m
where m.label = 'Mașina 2, parter';
insert into public.room_checkins (room_id, user_id, expires_at) values
  ('c-510', 'a0000000-0000-4000-8000-000000000001', now() + interval '2 hours');
insert into public.room_reports (room_id, user_id, kind) values
  ('c-510', 'a0000000-0000-4000-8000-000000000001', 'projector');
-- rezident1 has an approved room request (deleted on account deletion) and decided one for
-- rezident2 (anonymised to null on account deletion).
insert into public.room_requests (
  id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason, status, decided_by, decided_at
) values
  ('c6200000-0000-4000-8000-000000000011', '5-i', 'FMI', 'a0000000-0000-4000-8000-000000000001',
   date_trunc('hour', now()) + interval '10 days', date_trunc('hour', now()) + interval '10 days 2 hours',
   10, 'Cerere aprobată a lui rezident1, trebuie ștearsă la ștergerea contului.', 'approved',
   'a0000000-0000-4000-8000-000000000009', now() - interval '1 hour'),
  ('c6200000-0000-4000-8000-000000000012', '5-i', 'FMI', 'a0000000-0000-4000-8000-000000000002',
   date_trunc('hour', now()) + interval '11 days', date_trunc('hour', now()) + interval '11 days 2 hours',
   10, 'Cerere decisă de rezident1, trebuie păstrată cu decided_by null.', 'approved',
   'a0000000-0000-4000-8000-000000000001', now() - interval '1 hour');
insert into public.maintenance_reports (dorm_id, dorm_room_id, user_id, category, description) values
  ('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000101',
   'a0000000-0000-4000-8000-000000000001', 'plumbing', 'Curge robinetul de la chiuvetă.');
insert into public.announcements (dorm_id, floor, author_id, category, title, is_official) values
  ('d0000000-0000-4000-8000-000000000001', null, 'a0000000-0000-4000-8000-000000000001',
   'event', 'Ședință cu toți rezidenții', true);
-- rezident2 paid rezident1 back 5 lei, and rezident1 gave rezident2 2 lei.
insert into public.settlements (dorm_room_id, from_user, to_user, amount_cents) values
  ('d0000000-0000-4000-8000-000000000101', 'a0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000001', 500),
  ('d0000000-0000-4000-8000-000000000101', 'a0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000002', 200);
-- rezident1 lends the iron rezident2 asked for, and asks for something of their own.
update public.loan_requests
set status = 'accepted', lender_id = 'a0000000-0000-4000-8000-000000000001', accepted_at = now()
where item = 'Fier de călcat';
insert into public.loan_requests (dorm_id, floor, requester_id, item) values
  ('d0000000-0000-4000-8000-000000000001', 1, 'a0000000-0000-4000-8000-000000000001', 'Uscător de păr');

select set_eq(
  $$select * from pg_temp.columns_holding('a0000000-0000-4000-8000-000000000001')$$,
  'select table_name, column_name from handled_columns',
  'before: rezident1 has a row in every handled column (a new column needs a row in the setup)'
);

-- rezident2's balance before: -12,50 (half of 25 lei) + 5 lei paid back - 2 lei received.
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  'select display_name, balance_cents from public.room_balances() order by display_name',
  $$values ('demo.rezident1'::text, 950::bigint), ('demo.rezident2', -950)$$,
  'before: rezident1 +9,50 lei, rezident2 -9,50 lei'
);

-- Who may call it --------------------------------------------------------------------------------

reset role;
set local role anon;
select throws_ok('select public.delete_my_account()', '42501', null, 'anon cannot call delete_my_account');
select throws_ok('select * from public.my_report_photo_paths()', '42501', null, 'nor my_report_photo_paths');

reset role;
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd = 'DELETE'
      and policyname = 'Authors can delete the photo of their report'
  ),
  'authors may delete the photo of their report through Storage'
);

-- A photo left in Storage stops the deletion -----------------------------------------------------
-- coleg3 has a report with a photo. (The Storage API removes it in the app; the test does not
-- delete it, so it checks the refusal with coleg3 and the deletion itself with rezident1.)

insert into public.maintenance_reports (id, dorm_id, dorm_room_id, user_id, category, description) values
  ('c6200000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000202', 'a0000000-0000-4000-8000-000000000007', 'heating',
   'Caloriferul nu se încălzește deloc.');

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000007", "role": "authenticated"}';

select is_empty('select * from public.my_report_photo_paths()', 'no photo yet: no paths');
select lives_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('maintenance-photos', 'd0000000-0000-4000-8000-000000000001/c6200000-0000-4000-8000-000000000001.jpg')$$,
  'coleg3 uploads the photo of their report'
);
select results_eq(
  'select * from public.my_report_photo_paths()',
  $$values ('d0000000-0000-4000-8000-000000000001/c6200000-0000-4000-8000-000000000001.jpg'::text)$$,
  'my_report_photo_paths lists it, attached or not'
);
select throws_ok(
  'select public.delete_my_account()',
  'P0001', 'photos_remaining', 'with a photo still in Storage: photos_remaining'
);

reset role;
select ok(
  exists (select 1 from auth.users where id = 'a0000000-0000-4000-8000-000000000007'),
  'and nothing was deleted'
);

-- rezident1 deletes their account -----------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is_empty('select * from public.my_report_photo_paths()', 'rezident1 has no photo left');
select lives_ok('select public.delete_my_account()', 'rezident1 deletes their account');

reset role;

select is_empty(
  $$select * from pg_temp.columns_holding('a0000000-0000-4000-8000-000000000001')$$,
  'after: no handled column holds rezident1''s id'
);
select is_empty(
  $$select 1 from auth.users where id = 'a0000000-0000-4000-8000-000000000001'$$,
  'the auth user is gone'
);
select is_empty(
  $$select 1 from auth.identities where user_id = 'a0000000-0000-4000-8000-000000000001'$$,
  'and its identities'
);

-- Deleted: their own things, and the loans of both sides.
select is_empty(
  $$select 1 from public.announcements where title = 'Liniște după 22:00, vă rog'$$,
  'an announcement that is not official is deleted'
);
select is_empty(
  $$select 1 from public.loan_requests where item in ('Fier de călcat', 'Uscător de păr')$$,
  'the loans rezident1 was part of are deleted, on both sides'
);
select is_empty(
  $$select 1 from public.room_requests where id = 'c6200000-0000-4000-8000-000000000011'$$,
  'the student''s approved room request is deleted, freeing the room'
);

-- Anonymised: what the administration and the roommates need.
select results_eq(
  $$select user_id is null, status from public.maintenance_reports where description = 'Curge robinetul de la chiuvetă.'$$,
  $$values (true, 'sent'::text)$$,
  'the maintenance report stays for the administration, without an author'
);
select results_eq(
  $$select count(*)::int from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.id = 'e0000000-0000-4000-8000-000000000002' and s.user_id is null$$,
  array[1],
  'their share of the shared expense stays, without a user id'
);

-- What the others see now.
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  'select user_id, display_name, balance_cents, is_me, is_active from public.room_balances() order by balance_cents desc',
  $$values
    ('00000000-0000-0000-0000-000000000000'::uuid, 'Fost rezident'::text, 950::bigint, false, false),
    ('a0000000-0000-4000-8000-000000000002', 'demo.rezident2', -950, true, true)$$,
  'rezident2''s balance is unchanged; rezident1 appears as "Fost rezident"'
);
select is((select sum(balance_cents)::bigint from public.room_balances()), 0::bigint, 'the balances still add up to 0');
select throws_ok(
  $$select public.delete_expense('e0000000-0000-4000-8000-000000000002')$$,
  'P0001', 'not_allowed', 'nobody can delete an expense whose author left'
);
select results_eq(
  $$select author_name, can_delete from public.dorm_announcements(false) where title = 'Ședință cu toți rezidenții'$$,
  $$values ('Fost rezident'::text, false)$$,
  'the official announcement stays, signed "Fost rezident"; a resident cannot delete it'
);
select throws_ok(
  $$select public.delete_announcement((select id from public.dorm_announcements(false) where title = 'Ședință cu toți rezidenții'))$$,
  'P0001', 'not_allowed', 'nor hide it'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select results_eq(
  $$select can_delete from public.dorm_announcements(false) where title = 'Ședință cu toți rezidenții'$$,
  $$values (true)$$,
  'the dorm_admin still can'
);

-- Signed out, there is nothing to delete.
set local request.jwt.claims = '{"role": "authenticated"}';
select throws_ok('select public.delete_my_account()', 'P0001', 'not_signed_in', 'without a user: not_signed_in');

select * from finish();
rollback;
