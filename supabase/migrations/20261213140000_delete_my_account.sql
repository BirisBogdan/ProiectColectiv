-- TODO-62 (backlog #50): a student deletes their account and their data (GDPR, CLAUDE.md §3.10).
--
-- delete_my_account() handles every column that holds a user id, in two ways:
--   * deleted: what is only theirs, or useless without them: check-ins, room reports, laundry
--     bookings and machine reports, loans (both sides), invite codes, announcements that are not
--     official, roles, memberships, consents, the profile, and finally the auth user;
--   * anonymised (the id becomes null, shown as "Fost rezident"): what other people still need.
--     Shared expenses, their splits and settlements, so the roommates' balances do not change;
--     maintenance reports already sent to the administration; official announcements.
--
-- The photos of the maintenance reports are files in Storage. SQL cannot remove a file (deleting
-- the storage.objects row leaves the file itself in the storage backend), so the app removes
-- them first through the Storage API (features/core/queries/account.ts) and
-- delete_my_account refuses with photos_remaining while any is left. That way no photo outlives
-- the account, whatever the client does.
--
-- Every new column that holds a user id must be handled here in the same PR:
-- supabase/tests/delete_account.test.sql fails until it is.
--
-- Errors are raised with errcode P0001 and the error key as the message, like the dorm functions:
-- not_signed_in, photos_remaining. Deleting needs no consent (migration consents).

-- 1. Anonymised columns become nullable --------------------------------------------------------
-- The foreign keys go from "on delete cascade" to "on delete set null", so that even a user
-- deleted outside this function (by the project owner, from the dashboard) never takes the shared
-- rows with them.

alter table public.expenses
  alter column paid_by drop not null,
  alter column created_by drop not null,
  drop constraint expenses_paid_by_fkey,
  drop constraint expenses_created_by_fkey,
  add constraint expenses_paid_by_fkey
    foreign key (paid_by) references auth.users (id) on delete set null,
  add constraint expenses_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null;

-- A split of a deleted person stays, with user_id null, so the room's balances still add up to 0.
-- user_id can no longer be part of the primary key: a surrogate id takes its place, and the old
-- rule (one share per person and expense) stays as a unique constraint.
alter table public.expense_splits drop constraint expense_splits_pkey;
alter table public.expense_splits add column id uuid not null default gen_random_uuid();
alter table public.expense_splits add constraint expense_splits_pkey primary key (id);
alter table public.expense_splits alter column user_id drop not null;
alter table public.expense_splits
  add constraint expense_splits_one_per_person unique (expense_id, user_id);
alter table public.expense_splits drop constraint expense_splits_user_id_fkey;
alter table public.expense_splits
  add constraint expense_splits_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete set null;

alter table public.settlements
  alter column from_user drop not null,
  alter column to_user drop not null,
  drop constraint settlements_from_user_fkey,
  drop constraint settlements_to_user_fkey,
  add constraint settlements_from_user_fkey
    foreign key (from_user) references auth.users (id) on delete set null,
  add constraint settlements_to_user_fkey
    foreign key (to_user) references auth.users (id) on delete set null;

alter table public.maintenance_reports
  alter column user_id drop not null,
  drop constraint maintenance_reports_user_id_fkey,
  add constraint maintenance_reports_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete set null;

alter table public.announcements
  alter column author_id drop not null,
  drop constraint announcements_author_id_fkey,
  add constraint announcements_author_id_fkey
    foreign key (author_id) references auth.users (id) on delete set null;

comment on column public.expenses.paid_by is
  'Null = a former resident who deleted their account (TODO-62).';
comment on column public.expenses.created_by is
  'Null = a former resident who deleted their account (TODO-62).';
comment on column public.expense_splits.user_id is
  'Null = a former resident who deleted their account (TODO-62).';
comment on column public.settlements.from_user is
  'Null = a former resident who deleted their account (TODO-62).';
comment on column public.settlements.to_user is
  'Null = a former resident who deleted their account (TODO-62).';
comment on column public.maintenance_reports.user_id is
  'Null = the author deleted their account (TODO-62); the report stays for the administration.';
comment on column public.announcements.author_id is
  'Null = the author deleted their account (TODO-62); only official announcements stay.';

-- The table comments that waited for this function.
comment on table public.room_checkins is
  'Live check-ins per room. Holds user data: deleted by delete_my_account (TODO-62). Read counts '
  'through room_checkin_counts.';
comment on table public.room_reports is
  'Problem reports per room. Holds user data: deleted by delete_my_account (TODO-62). Read counts '
  'through room_recent_reports.';
comment on table public.dorm_invites is
  'Invite codes for joining a dorm room (TODO-43). Holds user data (created_by): deleted by '
  'delete_my_account (TODO-62).';
comment on table public.laundry_bookings is
  'Laundry slot bookings per machine (TODO-44). Holds user data (user_id): deleted by '
  'delete_my_account (TODO-62). Other residents see only slot availability via laundry_day().';
comment on table public.laundry_machine_issues is
  'Problems students report with a laundry machine (TODO-45). Holds user data (user_id): deleted '
  'by delete_my_account (TODO-62). Open = resolved_at is null.';
comment on table public.maintenance_reports is
  'Maintenance reports to the dorm administration (TODO-46). Written only by '
  'create_maintenance_report, attach_report_photo and set_report_status. Holds user data: '
  'anonymised by delete_my_account (TODO-62), after the app removed the photos.';
comment on table public.announcements is
  'Floor or dorm announcements (TODO-48). Read through dorm_announcements(), which shows the '
  'author by display name only. Holds user data (author_id): delete_my_account (TODO-62) deletes '
  'the author''s announcements and anonymises the official ones.';
comment on table public.expenses is
  'Shared expenses of a dorm room (TODO-49); notes only, no money moves through the app. Holds '
  'user data, like expense_splits and settlements: anonymised by delete_my_account (TODO-62), so '
  'the roommates'' balances do not change.';
comment on table public.loan_requests is
  'Lending between neighbours (TODO-50). Written only by ask_to_borrow, offer_to_lend, '
  'mark_returned and cancel_loan_request. Holds user data: deleted by delete_my_account '
  '(TODO-62), on both sides.';
comment on table public.consents is
  'Accepted versions of the privacy policy (TODO-61, CLAUDE.md §3.10). Append-only from the app: '
  'nobody updates or deletes a row. Holds user data: deleted by delete_my_account (TODO-62).';

-- 2. Readers that met a null author -------------------------------------------------------------
-- A null id must neither hide a row nor slip through a permission check: every comparison with
-- the caller below uses "is [not] distinct from" (CLAUDE.md §3.8).

-- room_balances: a former resident appears as one row, user id 00000000-0000-0000-0000-000000000000
-- and the name "Fost rezident", so the balances still add up to 0 and the roommates see what was
-- owed to (or by) someone who left. Same signature and columns as in migration expenses.
create or replace function public.room_balances()
returns table (user_id uuid, display_name text, balance_cents bigint, is_me boolean, is_active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_room_id uuid := public.my_dorm_room_id();
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member';
  end if;

  return query
  with movements (person, amount) as (
    select e.paid_by, e.amount_cents::bigint
    from public.expenses e
    where e.dorm_room_id = v_room_id and e.deleted_at is null
    union all
    select s.user_id, -s.share_cents::bigint
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.dorm_room_id = v_room_id and e.deleted_at is null
    union all
    select st.from_user, st.amount_cents::bigint
    from public.settlements st
    where st.dorm_room_id = v_room_id
    union all
    select st.to_user, -st.amount_cents::bigint
    from public.settlements st
    where st.dorm_room_id = v_room_id
    union all
    -- Everyone who lives there now appears, even with nothing recorded yet.
    select m.user_id, 0::bigint
    from public.dorm_members m
    where m.dorm_room_id = v_room_id and m.left_at is null
  )
  select
    coalesce(mv.person, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(p.display_name, 'Fost rezident'),
    sum(mv.amount)::bigint,
    mv.person is not distinct from v_user,
    exists (
      select 1 from public.dorm_members m
      where m.user_id = mv.person and m.dorm_room_id = v_room_id and m.left_at is null
    )
  from movements mv
  left join public.profiles p on p.id = mv.person
  group by mv.person, p.display_name
  order by (mv.person is not distinct from v_user) desc, coalesce(p.display_name, 'Fost rezident');
end;
$$;

-- delete_expense: an expense recorded by a former resident (created_by null) can be deleted by
-- nobody. With "<>" the null would have let any roommate through.
create or replace function public.delete_expense(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- After this long an expense stays, so nobody rewrites old accounts.
  c_window constant interval := interval '48 hours';
  v_expense public.expenses%rowtype;
begin
  select * into v_expense
  from public.expenses e
  where e.id = p_id
    and e.dorm_room_id = public.my_dorm_room_id()
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'not_found';
  end if;
  if v_expense.created_by is distinct from (select auth.uid()) then
    raise exception 'not_allowed';
  end if;
  if v_expense.created_at < now() - c_window then
    raise exception 'too_late';
  end if;

  update public.expenses set deleted_at = now() where id = v_expense.id;
end;
$$;

-- dorm_announcements: an official announcement whose author deleted their account stays, signed
-- "Fost rezident". Same signature and columns as in migration announcements.
create or replace function public.dorm_announcements(p_floor_only boolean default false)
returns table (
  id uuid,
  floor integer,
  category text,
  title text,
  body text,
  is_official boolean,
  author_name text,
  created_at timestamptz,
  expires_at timestamptz,
  can_delete boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_dorm_id uuid;
  v_floor integer;
begin
  select r.dorm_id, r.floor into v_dorm_id, v_floor
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = v_user
    and m.left_at is null;

  if v_dorm_id is null then
    raise exception 'not_member';
  end if;

  return query
  select
    a.id,
    a.floor,
    a.category,
    a.title,
    a.body,
    a.is_official,
    coalesce(p.display_name, 'Fost rezident'),
    a.created_at,
    a.expires_at,
    (a.author_id is not distinct from v_user or public.is_dorm_admin(a.dorm_id))
  from public.announcements a
  left join public.profiles p on p.id = a.author_id
  where a.dorm_id = v_dorm_id
    and a.deleted_at is null
    and a.expires_at > now()
    and (not coalesce(p_floor_only, false) or a.floor is null or a.floor = v_floor)
  order by a.is_official desc, a.created_at desc;
end;
$$;

-- delete_announcement: an announcement without an author can be hidden only by the dorm_admin.
create or replace function public.delete_announcement(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_row public.announcements%rowtype;
begin
  select * into v_row from public.announcements a where a.id = p_id for update;

  if not found
     or v_row.deleted_at is not null
     or not (public.is_dorm_member(v_row.dorm_id) or public.is_dorm_admin(v_row.dorm_id)) then
    raise exception 'not_found';
  end if;
  if not (
    (v_user is not null and v_row.author_id is not distinct from v_user)
    or public.is_dorm_admin(v_row.dorm_id)
  ) then
    raise exception 'not_allowed';
  end if;

  update public.announcements set deleted_at = now() where id = v_row.id;
end;
$$;

-- 3. The report photos ---------------------------------------------------------------------------

-- Authors may remove the photo of their own report (Storage API remove()), which the app does
-- before delete_my_account. The path rule is the one of the other maintenance-photos policies.
create policy "Authors can delete the photo of their report"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'maintenance-photos'
    and exists (
      select 1
      from public.maintenance_reports r
      where r.user_id = (select auth.uid())
        and name = r.dorm_id::text || '/' || r.id::text || '.jpg'
    )
  );

-- my_report_photo_paths: the files in maintenance-photos that belong to the caller's reports,
-- attached or not (an upload whose attach_report_photo failed is still a file of theirs).
create or replace function public.my_report_photo_paths()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from public.maintenance_reports r
  join storage.objects o
    on o.bucket_id = 'maintenance-photos'
   and o.name = r.dorm_id::text || '/' || r.id::text || '.jpg'
  where r.user_id = (select auth.uid())
  order by o.name;
$$;

-- 4. delete_my_account ---------------------------------------------------------------------------
-- Deletes the caller's account. Irreversible. The session ends with it: the auth user and its
-- sessions are gone, so the app signs out right after.
-- Errors: not_signed_in, photos_remaining (remove my_report_photo_paths() first).
create or replace function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_signed_in';
  end if;
  if exists (select 1 from public.my_report_photo_paths()) then
    raise exception 'photos_remaining';
  end if;

  -- Deleted: only theirs, or useless without them. ------------------------------------------
  -- An active check-in is ended first, so the live count (room-checkins broadcast) drops now.
  update public.room_checkins set ended_at = now() where user_id = v_user and ended_at is null;
  delete from public.room_checkins where user_id = v_user;
  delete from public.room_reports where user_id = v_user;
  delete from public.laundry_bookings where user_id = v_user;
  delete from public.laundry_machine_issues where user_id = v_user;
  -- A loan needs both people: the other side loses it too.
  delete from public.loan_requests where requester_id = v_user or lender_id = v_user;
  delete from public.dorm_invites where created_by = v_user;
  delete from public.announcements where author_id = v_user and not is_official;
  delete from public.user_roles where user_id = v_user;
  delete from public.dorm_members where user_id = v_user;
  delete from public.consents where user_id = v_user;

  -- Anonymised: other people still need them. ------------------------------------------------
  update public.announcements set author_id = null where author_id = v_user;
  update public.maintenance_reports set user_id = null, photo_path = null where user_id = v_user;
  update public.expenses set paid_by = null where paid_by = v_user;
  update public.expenses set created_by = null where created_by = v_user;
  update public.expense_splits set user_id = null where user_id = v_user;
  update public.settlements set from_user = null where from_user = v_user;
  update public.settlements set to_user = null where to_user = v_user;

  -- Last, the profile and the auth user (its identities and sessions go with it).
  delete from public.profiles where id = v_user;
  delete from auth.users where id = v_user;
end;
$$;

comment on function public.delete_my_account() is
  'TODO-62: deletes the caller''s account; deletes or anonymises every column holding their id. '
  'A new user-id column must be added here and to supabase/tests/delete_account.test.sql.';

revoke all on function public.my_report_photo_paths() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.my_report_photo_paths() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
