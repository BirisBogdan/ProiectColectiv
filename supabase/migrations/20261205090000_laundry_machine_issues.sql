-- TODO-45: broken, retired and reported laundry machines.
--
-- * Students report a problem with a machine (laundry_machine_issues, report_machine_issue).
-- * The dorm_admin takes a machine out of service or puts it back (set_machine_status). Out of
--   order or retired cancels the machine's future bookings with cancel_reason
--   'machine_out_of_order'; back to working closes the machine's open reports.
-- * The dorm_admin keeps the machine list up to date (add_laundry_machine,
--   rename_laundry_machine) and sees how many bookings a status change would cancel
--   (count_future_bookings), for the confirmation in MachineStatus.tsx.
-- * 3 not_working reports from different people in 24 hours show "Posibil defectă" in
--   laundry_day(), but the machine stays bookable: one person alone cannot block a machine,
--   only the dorm_admin can.
-- * No active booking can exist on a machine that is not working, for every client: a trigger
--   on laundry_bookings checks the machine status under a lock that set_machine_status also
--   takes, so a booking and a status change at the same moment cannot both win.

-- Table ------------------------------------------------------------------------------------------

create table public.laundry_machine_issues (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.laundry_machines (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null
    constraint laundry_machine_issues_kind
      check (kind in ('not_working', 'leaking', 'door_stuck', 'other')),
  note text null
    constraint laundry_machine_issues_note_length check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  resolved_at timestamptz null,
  constraint laundry_machine_issues_resolved_after_created
    check (resolved_at is null or resolved_at >= created_at)
);

comment on table public.laundry_machine_issues is
  'Problems students report with a laundry machine (TODO-45). Holds user data (user_id): '
  'deleted with the auth user (on delete cascade); add it to the account deletion function '
  'when that exists (CLAUDE.md §3.10). Open = resolved_at is null.';

-- At most one open report per person and machine.
create unique index laundry_machine_issues_one_open_per_user
  on public.laundry_machine_issues (machine_id, user_id)
  where resolved_at is null;

create index laundry_machine_issues_machine_recent_idx
  on public.laundry_machine_issues (machine_id, created_at)
  where resolved_at is null;

alter table public.laundry_machine_issues enable row level security;

-- A student reads their own reports; the dorm_admin reads the reports on their dorm's machines.
create policy "Users can read their own machine issues"
  on public.laundry_machine_issues
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Dorm admins can read the machine issues of their dorm"
  on public.laundry_machine_issues
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.laundry_machines m
      where m.id = laundry_machine_issues.machine_id
        and public.is_dorm_admin(m.dorm_id)
    )
  );

-- No direct writes: every change goes through the functions below.
revoke insert, update, delete, truncate on public.laundry_machine_issues from anon, authenticated;

-- No active booking on a machine that is not working -----------------------------------------------

-- `for share` waits for a set_machine_status() that is changing the same machine and then reads
-- the new status, so a booking racing an "out of order" either lands first (and is cancelled by
-- it) or is refused. Runs for every writer, service_role included.
create or replace function public.laundry_bookings_check_machine_working()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if new.status <> 'active' then
    return new;
  end if;

  select m.status into v_status
  from public.laundry_machines m
  where m.id = new.machine_id
  for share;

  if v_status is distinct from 'working' then
    raise exception 'machine_unavailable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.laundry_bookings_check_machine_working() from public, anon, authenticated;

create trigger laundry_bookings_machine_working
  before insert or update of status, machine_id on public.laundry_bookings
  for each row
  execute function public.laundry_bookings_check_machine_working();

-- Functions --------------------------------------------------------------------------------------

-- Reports a problem with a machine of the caller's dorm. At most one open report per person and
-- machine. Raises P0001 'not_member' (no such machine in the caller's dorm, or not signed in) or
-- 'already_reported'.
create or replace function public.report_machine_issue(
  p_machine_id uuid,
  p_kind text,
  p_note text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_dorm_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select m.dorm_id into v_dorm_id
  from public.laundry_machines m
  where m.id = p_machine_id
    and m.status <> 'retired';

  if v_user is null or v_dorm_id is null or not public.is_dorm_member(v_dorm_id) then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  begin
    insert into public.laundry_machine_issues (machine_id, user_id, kind, note)
    values (p_machine_id, v_user, p_kind, v_note)
    returning id into v_id;
  exception
    when unique_violation then
      raise exception 'already_reported' using errcode = 'P0001';
  end;

  return v_id;
end;
$$;

-- How many future active bookings a status change on this machine would cancel. dorm_admin of
-- the machine's dorm only; never says whose they are. Raises P0001 'not_dorm_admin'.
create or replace function public.count_future_bookings(p_machine_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dorm_id uuid;
begin
  select m.dorm_id into v_dorm_id
  from public.laundry_machines m
  where m.id = p_machine_id;

  if auth.uid() is null or v_dorm_id is null or not public.is_dorm_admin(v_dorm_id) then
    raise exception 'not_dorm_admin' using errcode = 'P0001';
  end if;

  return (
    select count(*)::integer
    from public.laundry_bookings b
    where b.machine_id = p_machine_id
      and b.status = 'active'
      and b.starts_at > now()
  );
end;
$$;

-- Sets a machine's status. dorm_admin of the machine's dorm only. Returns how many bookings it
-- cancelled. Raises P0001 'not_dorm_admin' or 'invalid_status'.
--   out_of_order, retired: cancels the future active bookings (cancel_reason
--     'machine_out_of_order'); a booking already under way is left alone.
--   working: closes the machine's open reports, so the "Posibil defectă" warning goes away.
create or replace function public.set_machine_status(p_machine_id uuid, p_status text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_dorm_id uuid;
  v_cancelled integer := 0;
begin
  -- Lock the machine first: a concurrent booking waits in its trigger, then sees the new status.
  select m.dorm_id into v_dorm_id
  from public.laundry_machines m
  where m.id = p_machine_id
  for update;

  if auth.uid() is null or v_dorm_id is null or not public.is_dorm_admin(v_dorm_id) then
    raise exception 'not_dorm_admin' using errcode = 'P0001';
  end if;

  if p_status is null or p_status not in ('working', 'out_of_order', 'retired') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;

  update public.laundry_machines m
  set status = p_status
  where m.id = p_machine_id;

  if p_status = 'working' then
    update public.laundry_machine_issues i
    set resolved_at = v_now
    where i.machine_id = p_machine_id
      and i.resolved_at is null;
  else
    update public.laundry_bookings b
    set status = 'cancelled',
        cancelled_at = v_now,
        cancel_reason = 'machine_out_of_order'
    where b.machine_id = p_machine_id
      and b.status = 'active'
      and b.starts_at > v_now;
    get diagnostics v_cancelled = row_count;
  end if;

  return v_cancelled;
end;
$$;

-- Adds a machine to a dorm the caller is dorm_admin of. p_dorm_id may be left out when the
-- caller administers exactly one dorm. Raises P0001 'not_dorm_admin', 'invalid_label',
-- 'invalid_kind' or 'label_taken'.
create or replace function public.add_laundry_machine(
  p_label text,
  p_kind text,
  p_dorm_id uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_dorm_id uuid := p_dorm_id;
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not_dorm_admin' using errcode = 'P0001';
  end if;

  -- No dorm given: the one the caller administers. With more than one, they must say which.
  if v_dorm_id is null then
    select case when count(*) = 1 then (array_agg(r.dorm_id))[1] end
    into v_dorm_id
    from public.user_roles r
    where r.user_id = v_user
      and r.role = 'dorm_admin';
  end if;

  if v_dorm_id is null or not public.is_dorm_admin(v_dorm_id) then
    raise exception 'not_dorm_admin' using errcode = 'P0001';
  end if;

  if char_length(v_label) not between 1 and 60 then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;

  if p_kind is null or p_kind not in ('washer', 'dryer') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;

  begin
    insert into public.laundry_machines (dorm_id, label, kind)
    values (v_dorm_id, v_label, p_kind)
    returning id into v_id;
  exception
    when unique_violation then
      raise exception 'label_taken' using errcode = 'P0001';
  end;

  return v_id;
end;
$$;

-- Renames a machine. dorm_admin of the machine's dorm only. Raises P0001 'not_dorm_admin',
-- 'invalid_label' or 'label_taken'.
create or replace function public.rename_laundry_machine(p_machine_id uuid, p_label text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_dorm_id uuid;
  v_label text := btrim(coalesce(p_label, ''));
begin
  select m.dorm_id into v_dorm_id
  from public.laundry_machines m
  where m.id = p_machine_id;

  if auth.uid() is null or v_dorm_id is null or not public.is_dorm_admin(v_dorm_id) then
    raise exception 'not_dorm_admin' using errcode = 'P0001';
  end if;

  if char_length(v_label) not between 1 and 60 then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;

  begin
    update public.laundry_machines m
    set label = v_label
    where m.id = p_machine_id;
  exception
    when unique_violation then
      raise exception 'label_taken' using errcode = 'P0001';
  end;
end;
$$;

-- laundry_day() with the "Posibil defectă" warning ---------------------------------------------
-- Same as TODO-44's version, plus possibly_broken. The return type changes, so it is dropped and
-- created again, with the same grants.

drop function public.laundry_day(uuid, date);

create function public.laundry_day(
  p_dorm_id uuid,
  p_date date
)
returns table (
  machine_id uuid,
  machine_label text,
  machine_kind text,
  machine_status text,
  possibly_broken boolean,
  starts_at timestamptz,
  ends_at timestamptz,
  state text,
  booking_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Demo constants until the pilot dorm sets its own schedule.
  c_tz constant text := 'Europe/Bucharest';
  c_slot_len constant interval := interval '90 minutes';
  c_opens_at constant time := time '07:00';
  c_closes_at constant time := time '23:00';
  -- TODO-45: this many not_working reports from different people in this window.
  c_broken_reports constant integer := 3;
  c_broken_window constant interval := interval '24 hours';

  v_user uuid := auth.uid();
  v_now timestamptz := now();
  v_opens timestamptz := (p_date + c_opens_at) at time zone c_tz;
  v_closes timestamptz := (p_date + c_closes_at) at time zone c_tz;
begin
  if v_user is null or not (public.is_dorm_member(p_dorm_id) or public.is_dorm_admin(p_dorm_id)) then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  return query
  with slots as (
    select
      s.slot_start as starts_at,
      s.slot_start + c_slot_len as ends_at
    from generate_series(v_opens, v_closes - c_slot_len, c_slot_len) as s(slot_start)
  ),
  broken as (
    select i.machine_id
    from public.laundry_machine_issues i
    where i.kind = 'not_working'
      and i.resolved_at is null
      and i.created_at > v_now - c_broken_window
    group by i.machine_id
    having count(distinct i.user_id) >= c_broken_reports
  )
  select
    m.id as machine_id,
    m.label as machine_label,
    m.kind as machine_kind,
    m.status as machine_status,
    (m.status = 'working' and br.machine_id is not null) as possibly_broken,
    s.starts_at,
    s.ends_at,
    case
      when s.starts_at <= v_now then 'past'
      when b.user_id = v_user then 'mine'
      when b.id is not null then 'booked'
      else 'free'
    end as state,
    case
      when s.starts_at > v_now and b.user_id = v_user then b.id
      else null
    end as booking_id
  from public.laundry_machines m
  cross join slots s
  left join broken br on br.machine_id = m.id
  left join public.laundry_bookings b
    on b.machine_id = m.id
    and b.status = 'active'
    and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(s.starts_at, s.ends_at, '[)')
  where m.dorm_id = p_dorm_id
    and m.status <> 'retired'
  order by m.label, s.starts_at;
end;
$$;

-- Grants -----------------------------------------------------------------------------------------

revoke all on function public.report_machine_issue(uuid, text, text) from public, anon;
revoke all on function public.count_future_bookings(uuid) from public, anon;
revoke all on function public.set_machine_status(uuid, text) from public, anon;
revoke all on function public.add_laundry_machine(text, text, uuid) from public, anon;
revoke all on function public.rename_laundry_machine(uuid, text) from public, anon;
revoke all on function public.laundry_day(uuid, date) from public, anon;
grant execute on function public.report_machine_issue(uuid, text, text) to authenticated;
grant execute on function public.count_future_bookings(uuid) to authenticated;
grant execute on function public.set_machine_status(uuid, text) to authenticated;
grant execute on function public.add_laundry_machine(text, text, uuid) to authenticated;
grant execute on function public.rename_laundry_machine(uuid, text) to authenticated;
grant execute on function public.laundry_day(uuid, date) to authenticated;
