-- TODO-44 (backlog #42): laundry bookings. No two active bookings may overlap on the same
-- machine, even when two people press "book" in the same second: the exclusion constraint is
-- the rule, the greyed-out slots in the UI only a hint (CLAUDE.md §3.7).
--
-- Errors are raised with errcode P0001 and the error key as the message, like TODO-43.

create extension if not exists btree_gist with schema extensions;

-- The rules ---------------------------------------------------------------------------------------
-- DEMO values until the pilot dorm tells us its own (TODO.md, stage 5, "Ce trebuie înainte"):
-- 90-minute slots from 07:00 to 23:00 Romania time, booked at most 7 days ahead (today and the
-- next 6 days), at most 2 future bookings per person. The one place they are defined; the UI's
-- copy is in features/dorm/components/LaundryDayGrid.tsx and the mock.
create or replace function public.laundry_rules()
returns table (
  slot_minutes integer,
  opens_at time,
  closes_at time,
  book_ahead_days integer,
  max_future_bookings integer
)
language sql
immutable
set search_path = ''
as $$
  select 90, time '07:00', time '23:00', 7, 2;
$$;

-- The slot start instants of a day in Bucharest: 07:00, 08:30, ... while a slot ends by 23:00.
-- 07:00 is converted with the offset of that day, so the day the clocks change (last Sunday of
-- March and of October) has the same wall-clock slots as any other day.
create or replace function public.laundry_slot_starts(p_date date)
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  select generate_series(
    (p_date + r.opens_at) at time zone 'Europe/Bucharest',
    ((p_date + r.closes_at) at time zone 'Europe/Bucharest') - make_interval(mins => r.slot_minutes),
    make_interval(mins => r.slot_minutes)
  )
  from public.laundry_rules() r;
$$;

-- The table ---------------------------------------------------------------------------------------

create table public.laundry_bookings (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.laundry_machines (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active'
    constraint laundry_bookings_status check (status in ('active', 'cancelled')),
  -- Null when the person cancelled it themselves. 'left_room': leave_dorm_room().
  -- 'machine_out_of_order': the dorm_admin took the machine out of use (TODO-45).
  cancel_reason text null
    constraint laundry_bookings_cancel_reason check (cancel_reason in ('left_room', 'machine_out_of_order')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz null,
  constraint laundry_bookings_ends_after_starts check (ends_at > starts_at),
  constraint laundry_bookings_cancelled_at check ((status = 'cancelled') = (cancelled_at is not null)),
  constraint laundry_bookings_reason_only_cancelled check (cancel_reason is null or status = 'cancelled'),
  -- The rule itself: two active bookings of one machine never overlap. '[)' so a slot that
  -- ends at 08:30 and one that starts at 08:30 do not overlap.
  constraint laundry_bookings_no_overlap exclude using gist (
    machine_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'active')
);

comment on table public.laundry_bookings is
  'Laundry bookings (TODO-44). Written only by book_laundry_slot, cancel_laundry_booking and '
  'leave_dorm_room. Others see a slot as "booked" through laundry_day(), never who booked it. '
  'Holds user data: add it to the account deletion function when that exists (CLAUDE.md §3.10).';

create index laundry_bookings_user_active_idx
  on public.laundry_bookings (user_id, starts_at)
  where status = 'active';

alter table public.laundry_bookings enable row level security;

-- Only your own bookings. The grid of the dorm comes from laundry_day(), without user ids.
create policy "Users can read their own bookings"
  on public.laundry_bookings
  for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.laundry_bookings from anon;
revoke insert, update, delete, truncate on public.laundry_bookings from authenticated;

-- book_laundry_slot -------------------------------------------------------------------------------
-- Books one slot and returns the booking (the LaundryBooking shape of the UI).
-- Errors, in the order of the mock: machine_unavailable (unknown, out of order or retired),
-- not_member (not a member of the machine's dorm), invalid_slot (not the start of a slot, in the
-- past, or beyond the booking window), slot_taken, too_many_bookings.
create or replace function public.book_laundry_slot(p_machine_id uuid, p_starts_at timestamptz)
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
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_rules record;
  v_machine public.laundry_machines%rowtype;
  v_date date;
  v_today date := (now() at time zone 'Europe/Bucharest')::date;
  v_ends_at timestamptz;
  v_booking public.laundry_bookings%rowtype;
begin
  select * into v_rules from public.laundry_rules();

  -- "for share": the machine cannot be taken out of use while this booking is being made.
  select * into v_machine from public.laundry_machines m where m.id = p_machine_id for share;
  if not found then
    raise exception 'machine_unavailable';
  end if;
  if v_user is null or not public.is_dorm_member(v_machine.dorm_id) then
    raise exception 'not_member';
  end if;
  if v_machine.status <> 'working' then
    raise exception 'machine_unavailable';
  end if;

  v_date := (p_starts_at at time zone 'Europe/Bucharest')::date;
  if p_starts_at is null
     or p_starts_at <= now()
     or v_date > v_today + (v_rules.book_ahead_days - 1)
     or not exists (select 1 from public.laundry_slot_starts(v_date) s where s = p_starts_at) then
    raise exception 'invalid_slot';
  end if;
  v_ends_at := p_starts_at + make_interval(mins => v_rules.slot_minutes);

  -- One booking at a time per person, so two parallel calls cannot both pass the limit below.
  perform 1 from public.profiles p where p.id = v_user for update;

  if exists (
    select 1
    from public.laundry_bookings b
    where b.machine_id = v_machine.id
      and b.status = 'active'
      and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'slot_taken';
  end if;

  if (
    select count(*)
    from public.laundry_bookings b
    where b.user_id = v_user
      and b.status = 'active'
      and b.starts_at > now()
  ) >= v_rules.max_future_bookings then
    raise exception 'too_many_bookings';
  end if;

  begin
    insert into public.laundry_bookings (machine_id, user_id, starts_at, ends_at)
    values (v_machine.id, v_user, p_starts_at, v_ends_at)
    returning * into v_booking;
  exception when exclusion_violation then
    -- Someone else booked the same slot between the check above and this insert.
    raise exception 'slot_taken';
  end;

  return query
  select v_booking.id, v_booking.machine_id, v_machine.label, v_booking.starts_at,
         v_booking.ends_at, v_booking.status, v_booking.cancel_reason;
end;
$$;

-- cancel_laundry_booking --------------------------------------------------------------------------
-- Cancels one of your own bookings before it starts. Errors: not_found (not yours, unknown or
-- already cancelled), already_started.
create or replace function public.cancel_laundry_booking(p_booking_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_booking public.laundry_bookings%rowtype;
begin
  select * into v_booking
  from public.laundry_bookings b
  where b.id = p_booking_id
    and b.user_id = (select auth.uid())
  for update;

  if not found or v_booking.status <> 'active' then
    raise exception 'not_found';
  end if;
  if v_booking.starts_at <= now() then
    raise exception 'already_started';
  end if;

  update public.laundry_bookings
  set status = 'cancelled', cancelled_at = now(), cancel_reason = null
  where id = v_booking.id;
end;
$$;

-- laundry_day -------------------------------------------------------------------------------------
-- Every slot of a Bucharest day for each machine of the dorm that is not retired, with its state:
-- 'past' (already started), 'mine' (with booking_id, so it can be cancelled), 'booked' or 'free'.
-- It never returns who booked a slot. For the dorm's members and its dorm_admin; anyone else gets
-- not_member. possibly_broken is false until TODO-45 adds the "Posibil defectă" rule.
create or replace function public.laundry_day(p_dorm_id uuid, p_date date)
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
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_slot interval := (select make_interval(mins => r.slot_minutes) from public.laundry_rules() r);
begin
  if v_user is null or not (public.is_dorm_member(p_dorm_id) or public.is_dorm_admin(p_dorm_id)) then
    raise exception 'not_member';
  end if;

  return query
  select
    m.id,
    m.label,
    m.kind,
    m.status,
    false,
    s.slot_start,
    s.slot_start + v_slot,
    case
      when s.slot_start <= now() then 'past'
      when b.user_id = v_user then 'mine'
      when b.id is not null then 'booked'
      else 'free'
    end,
    case when b.user_id = v_user and s.slot_start > now() then b.id end
  from public.laundry_machines m
  cross join public.laundry_slot_starts(p_date) as s (slot_start)
  left join public.laundry_bookings b
    on b.machine_id = m.id
   and b.status = 'active'
   and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(s.slot_start, s.slot_start + v_slot, '[)')
  where m.dorm_id = p_dorm_id
    and m.status <> 'retired'
  order by m.label, s.slot_start;
end;
$$;

-- leave_dorm_room, completed (TODO-43 step 3, TODO-44 step 5) ----------------------------------------
-- Same as in the dorm_invites migration, plus: the person's future bookings are cancelled with
-- the reason 'left_room', so the slots free up for the people who still live there.
create or replace function public.leave_dorm_room()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_member public.dorm_members%rowtype;
begin
  select * into v_member
  from public.dorm_members m
  where m.user_id = v_user
    and m.left_at is null
  for update;

  if not found then
    raise exception 'not_member';
  end if;

  update public.dorm_members set left_at = now() where id = v_member.id;

  update public.dorm_invites
  set revoked_at = now()
  where created_by = v_user
    and dorm_room_id = v_member.dorm_room_id
    and revoked_at is null;

  update public.laundry_bookings
  set status = 'cancelled', cancelled_at = now(), cancel_reason = 'left_room'
  where user_id = v_user
    and status = 'active'
    and starts_at > now();
end;
$$;

revoke all on function public.laundry_rules() from public, anon;
revoke all on function public.laundry_slot_starts(date) from public, anon;
revoke all on function public.book_laundry_slot(uuid, timestamptz) from public, anon;
revoke all on function public.cancel_laundry_booking(uuid) from public, anon;
revoke all on function public.laundry_day(uuid, date) from public, anon;
grant execute on function public.laundry_rules() to authenticated;
grant execute on function public.laundry_slot_starts(date) to authenticated;
grant execute on function public.book_laundry_slot(uuid, timestamptz) to authenticated;
grant execute on function public.cancel_laundry_booking(uuid) to authenticated;
grant execute on function public.laundry_day(uuid, date) to authenticated;
