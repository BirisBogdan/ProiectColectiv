-- TODO-71 (backlog #19): an approved room request occupies the room, like a class.
--
-- room_approved_intervals gives the public part of the approved requests (room and interval,
-- nothing else) and room_status counts them next to the timetable. rooms_with_status calls
-- room_status, so the list, the filters and the plan follow without a change. Pending, rejected
-- and cancelled requests change nothing.

-- The approved intervals in the week (Monday to Sunday, Europe/Bucharest) of p_at, for every room
-- or only p_room_id. One row per calendar day, in the shape of room_day_entries; an interval that
-- goes past midnight is cut per day and ends at "24:00".
-- security definer because the public has no right on room_requests: never return more than the
-- room and the time here (not the student, the reason, the number of people or the note).
create or replace function public.room_approved_intervals(
  p_at timestamptz,
  p_room_id text default null
)
returns table (
  room_id text,
  day smallint,
  start_time text,
  end_time text
)
language sql
stable
security definer
set search_path = ''
as $$
  with week as (
    select date_trunc('week', p_at at time zone 'Europe/Bucharest') as monday
  ),
  approved as (
    select rr.room_id,
      greatest(rr.starts_at at time zone 'Europe/Bucharest', w.monday) as starts_at,
      least(rr.ends_at at time zone 'Europe/Bucharest', w.monday + interval '7 days') as ends_at
    from public.room_requests rr, week w
    where rr.status = 'approved'
      and (p_room_id is null or rr.room_id = p_room_id)
      and rr.starts_at < (w.monday + interval '7 days') at time zone 'Europe/Bucharest'
      and rr.ends_at > w.monday at time zone 'Europe/Bucharest'
  )
  select a.room_id,
    extract(isodow from d.midnight)::smallint,
    to_char(greatest(a.starts_at, d.midnight), 'HH24:MI'),
    case
      when a.ends_at >= d.midnight + interval '1 day' then '24:00'
      else to_char(a.ends_at, 'HH24:MI')
    end
  from approved a
  cross join lateral generate_series(
    date_trunc('day', a.starts_at), a.ends_at, interval '1 day'
  ) as d (midnight)
  where d.midnight < a.ends_at -- ends exactly at midnight: nothing on the next day
  order by a.room_id, d.midnight, a.starts_at;
$$;

revoke all on function public.room_approved_intervals(timestamptz, text) from public;
grant execute on function public.room_approved_intervals(timestamptz, text) to anon, authenticated;

-- Computes whether a room is free or occupied at `p_at`, evaluated in Europe/Bucharest.
-- Mirrors `computeStatus` in `apps/web/features/rooms/server/status.ts`:
--   - unknown room -> ('unknown', null)
--   - outside the teaching periods the timetable says nothing: 'occupied' during an approved
--     request, otherwise ('unknown', null), never 'free'
--   - rows with parity 'odd' or 'even' only count in teaching weeks of that parity
--   - end times are exclusive
--   - back-to-back or overlapping classes and approved requests are merged into one occupied chain
-- Admin overrides (backlog #18) are not part of the status yet; check-ins are shown next to it,
-- never folded into it (CLAUDE.md §4).
create or replace function public.room_status(
  p_room_id text,
  p_at timestamptz
)
returns table (
  status text,
  until text
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Europe/Bucharest';
  v_day smallint := extract(isodow from v_local)::smallint;
  v_minute integer := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
  v_week integer := public.teaching_week(p_at);
  v_busy int4multirange; -- minutes of the day; a multirange joins overlapping and adjacent ranges
  v_until integer;
begin
  if not exists (select 1 from public.rooms r where r.id = p_room_id) then
    return query select 'unknown'::text, null::text;
    return;
  end if;

  select range_agg(int4range(
    (extract(epoch from b.start_time) / 60)::integer,
    (extract(epoch from b.end_time) / 60)::integer
  ))
  into v_busy
  from (
    select rs.start_time, rs.end_time
    from public.room_schedule rs
    where v_week is not null
      and rs.room_id = p_room_id
      and rs.day = v_day
      and rs.parity in ('all', case when v_week % 2 = 1 then 'odd' else 'even' end)
    union all
    select ai.start_time::time, ai.end_time::time
    from public.room_approved_intervals(p_at, p_room_id) ai
    where ai.day = v_day
  ) b;

  select upper(r) into v_until from unnest(v_busy) as r where r @> v_minute;
  if v_until is not null then
    return query select 'occupied'::text, to_char(make_interval(mins => v_until), 'HH24:MI');
    return;
  end if;

  if v_week is null then
    return query select 'unknown'::text, null::text;
    return;
  end if;

  select min(lower(r)) into v_until from unnest(v_busy) as r where lower(r) > v_minute;
  return query select 'free'::text, to_char(make_interval(mins => v_until), 'HH24:MI');
end;
$$;
