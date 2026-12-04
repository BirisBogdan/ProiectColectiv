-- TODO-44: laundry bookings with overlap protection (CLAUDE.md §3.7).
-- Two active bookings may never overlap on the same machine, even under concurrent calls:
-- the GiST exclusion constraint enforces this in Postgres for every client and even service_role.
--
-- Demo rules (marked below until the pilot dorm tells us its own):
--   * 90-minute slots
--   * 07:00-23:00 Europe/Bucharest (last slot starts at 20:30, ends at 22:00)
--   * bookable up to 7 days ahead (today and the next 6 Bucharest days)
--   * at most 2 active future bookings per student

create extension if not exists btree_gist with schema extensions;

create table public.laundry_bookings (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.laundry_machines (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active'
    constraint laundry_bookings_status check (status in ('active', 'cancelled')),
  cancel_reason text null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz null,
  constraint laundry_bookings_ends_after_starts check (ends_at > starts_at),
  constraint laundry_bookings_cancelled_consistency check (
    (status = 'active' and cancelled_at is null)
    or (status = 'cancelled' and cancelled_at is not null)
  ),
  constraint laundry_bookings_no_overlap exclude using gist (
    machine_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'active')
);

comment on table public.laundry_bookings is
  'Laundry slot bookings per machine (TODO-44). Holds user data (user_id): deleted with '
  'the auth user (on delete cascade); add it to the account deletion function when that '
  'exists (CLAUDE.md §3.10). Other residents see only slot availability via laundry_day().';

create index laundry_bookings_user_upcoming_idx
  on public.laundry_bookings (user_id, starts_at)
  where status = 'active';

create index laundry_bookings_machine_active_idx
  on public.laundry_bookings (machine_id, starts_at)
  where status = 'active';

-- RLS --------------------------------------------------------------------------------------------

alter table public.laundry_bookings enable row level security;

-- Each student reads only their own bookings; the day grid comes from laundry_day().
create policy "Users can read their own laundry bookings"
  on public.laundry_bookings
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- No direct writes: every change goes through the functions below.
revoke insert, update, delete, truncate on public.laundry_bookings from anon, authenticated;

-- Functions --------------------------------------------------------------------------------------

-- Books a 90-minute laundry slot on a working machine in the caller's dorm.
-- Raises P0001 with distinct error messages:
--   not_member | machine_unavailable | invalid_slot | slot_taken | too_many_bookings
create or replace function public.book_laundry_slot(
  p_machine_id uuid,
  p_starts_at timestamptz
)
returns table (
  id uuid,
  machine_id uuid,
  machine_label text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  cancel_reason text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Demo constants until the pilot dorm sets its own schedule.
  c_tz constant text := 'Europe/Bucharest';
  c_slot_len constant interval := interval '90 minutes';
  c_opens_at constant time := time '07:00';
  c_closes_at constant time := time '23:00';
  c_book_ahead_days constant integer := 7;
  c_max_future_bookings constant integer := 2;

  v_user uuid := auth.uid();
  v_dorm_id uuid;
  v_label text;
  v_machine_status text;
  v_now timestamptz := now();
  v_slot_date date;
  v_today date;
  v_opens timestamptz;
  v_closes timestamptz;
  v_ends_at timestamptz;
  v_future_count integer;
begin
  if v_user is null then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  select m.dorm_id, m.label, m.status
  into v_dorm_id, v_label, v_machine_status
  from public.laundry_machines m
  where m.id = p_machine_id;

  if v_dorm_id is null then
    if public.my_dorm_id() is null then
      raise exception 'not_member' using errcode = 'P0001';
    end if;
    raise exception 'machine_unavailable' using errcode = 'P0001';
  end if;

  if not public.is_dorm_member(v_dorm_id) then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  if v_machine_status <> 'working' then
    raise exception 'machine_unavailable' using errcode = 'P0001';
  end if;

  if p_starts_at is null or p_starts_at <= v_now then
    raise exception 'invalid_slot' using errcode = 'P0001';
  end if;

  v_slot_date := (p_starts_at at time zone c_tz)::date;
  v_today := (v_now at time zone c_tz)::date;

  if v_slot_date > v_today + (c_book_ahead_days - 1) then
    raise exception 'invalid_slot' using errcode = 'P0001';
  end if;

  v_opens := (v_slot_date + c_opens_at) at time zone c_tz;
  v_closes := (v_slot_date + c_closes_at) at time zone c_tz;

  if not exists (
    select 1
    from generate_series(v_opens, v_closes - c_slot_len, c_slot_len) as s(slot_start)
    where s.slot_start = p_starts_at
  ) then
    raise exception 'invalid_slot' using errcode = 'P0001';
  end if;

  select count(*)::integer
  into v_future_count
  from public.laundry_bookings b
  where b.user_id = v_user
    and b.status = 'active'
    and b.starts_at > v_now;

  if v_future_count >= c_max_future_bookings then
    raise exception 'too_many_bookings' using errcode = 'P0001';
  end if;

  v_ends_at := p_starts_at + c_slot_len;

  begin
    return query
    insert into public.laundry_bookings as b (machine_id, user_id, starts_at, ends_at)
    values (p_machine_id, v_user, p_starts_at, v_ends_at)
    returning b.id, b.machine_id, v_label, b.starts_at, b.ends_at, b.status, b.cancel_reason;
  exception
    when exclusion_violation then
      raise exception 'slot_taken' using errcode = 'P0001';
  end;
end;
$$;

-- Cancels one of the caller's own active bookings, only before it starts.
-- Raises P0001 with 'not_found' or 'already_started'.
create or replace function public.cancel_laundry_booking(p_booking_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_starts_at timestamptz;
  v_status text;
begin
  if v_user is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  select b.starts_at, b.status
  into v_starts_at, v_status
  from public.laundry_bookings b
  where b.id = p_booking_id
    and b.user_id = v_user
  for update;

  if not found or v_status <> 'active' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if v_starts_at <= now() then
    raise exception 'already_started' using errcode = 'P0001';
  end if;

  update public.laundry_bookings
  set status = 'cancelled',
      cancelled_at = now()
  where id = p_booking_id;
end;
$$;

-- Returns every non-retired machine's slots for a Bucharest date, with state:
--   past | mine | booked | free
-- Never returns who booked a slot (no user_id). booking_id is populated only for 'mine'.
-- Raises P0001 with 'not_member' if the caller is neither a member nor a dorm_admin of p_dorm_id.
create or replace function public.laundry_day(
  p_dorm_id uuid,
  p_date date
)
returns table (
  machine_id uuid,
  machine_label text,
  machine_kind text,
  machine_status text,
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
  )
  select
    m.id as machine_id,
    m.label as machine_label,
    m.kind as machine_kind,
    m.status as machine_status,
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
  left join public.laundry_bookings b
    on b.machine_id = m.id
    and b.status = 'active'
    and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(s.starts_at, s.ends_at, '[)')
  where m.dorm_id = p_dorm_id
    and m.status <> 'retired'
  order by m.label, s.starts_at;
end;
$$;

-- Update leave_dorm_room() from TODO-43 to also cancel the caller's future active bookings.
create or replace function public.leave_dorm_room()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_user is null then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  update public.dorm_members m
  set left_at = v_now
  where m.user_id = v_user
    and m.left_at is null;

  if not found then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  update public.laundry_bookings b
  set status = 'cancelled',
      cancelled_at = v_now
  where b.user_id = v_user
    and b.status = 'active'
    and b.starts_at > v_now;
end;
$$;

revoke all on function public.book_laundry_slot(uuid, timestamptz) from public, anon;
revoke all on function public.cancel_laundry_booking(uuid) from public, anon;
revoke all on function public.laundry_day(uuid, date) from public, anon;
grant execute on function public.book_laundry_slot(uuid, timestamptz) to authenticated;
grant execute on function public.cancel_laundry_booking(uuid) to authenticated;
grant execute on function public.laundry_day(uuid, date) to authenticated;
