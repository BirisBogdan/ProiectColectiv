-- TODO-31: the app reads the rooms, the timetable and the status from Supabase.
--
-- Decision (TODO-31, CLAUDE.md §3.2): the room catalog, the timetable and the teaching periods
-- are PUBLIC, so anon may read them. They are already public on the faculty's website, /rooms
-- works without sign-in, and this way no server key is needed by the app. Writes stay as they
-- were: no client role has a write policy, only the importer (service_role) loads them.
-- What stays authenticated-only: schedule_import_batches (import history, not needed by the
-- app), check-ins and reports (their own migrations decide, TODO-34).

create policy "Anyone can read faculties"
  on public.faculties for select to anon using (true);

create policy "Anyone can read buildings"
  on public.buildings for select to anon using (true);

create policy "Anyone can read rooms"
  on public.rooms for select to anon using (true);

create policy "Anyone can read room_schedule"
  on public.room_schedule for select to anon using (true);

create policy "Anyone can read teaching_periods"
  on public.teaching_periods for select to anon using (true);

-- Every room (or only p_room_id) with its building name and its status at p_at, in one call:
-- the list page needs all of them, and one call per room would be one round trip per room.
-- The status is room_status, so the rules live in one place (TODO-18, TODO-30).
-- Runs with the caller's rights (security invoker, the default): RLS on rooms and buildings
-- applies. capacity and floor may be null = not checked yet (TODO-28), and stay null.
create or replace function public.rooms_with_status(
  p_at timestamptz,
  p_room_id text default null
)
returns table (
  id text,
  building_id text,
  building_name text,
  code text,
  floor integer,
  capacity integer,
  has_outlets boolean,
  has_projector boolean,
  status text,
  until text
)
language sql
stable
set search_path = ''
as $$
  select r.id, r.building_id, b.name, r.code, r.floor, r.capacity, r.has_outlets, r.has_projector,
    s.status, s.until
  from public.rooms r
  join public.buildings b on b.id = r.building_id
  cross join lateral public.room_status(r.id, p_at) s
  where p_room_id is null or r.id = p_room_id
  order by r.code;
$$;

-- The classes on the day of p_at (Europe/Bucharest), for every room or only p_room_id, sorted
-- by room and start. Same rules as room_status: nothing outside the teaching periods, and
-- odd/even-only rows only in weeks of that parity. Mirrors entriesToday in
-- apps/web/features/rooms/server/calendar.ts. Times are "HH:MM", like the app's contract.
create or replace function public.room_day_entries(
  p_at timestamptz,
  p_room_id text default null
)
returns table (
  room_id text,
  day smallint,
  start_time text,
  end_time text,
  subject text,
  group_name text,
  parity text
)
language sql
stable
set search_path = ''
as $$
  with week as (
    select public.teaching_week(p_at) as n
  )
  select rs.room_id, rs.day, to_char(rs.start_time, 'HH24:MI'), to_char(rs.end_time, 'HH24:MI'),
    rs.subject, rs.group_name, rs.parity
  from public.room_schedule rs, week w
  where w.n is not null
    and (p_room_id is null or rs.room_id = p_room_id)
    and rs.day = extract(isodow from (p_at at time zone 'Europe/Bucharest'))::smallint
    and rs.parity in ('all', case when w.n % 2 = 1 then 'odd' else 'even' end)
  order by rs.room_id, rs.start_time;
$$;

grant execute on function public.rooms_with_status(timestamptz, text) to anon, authenticated;
grant execute on function public.room_day_entries(timestamptz, text) to anon, authenticated;
