-- TODO-36: problem reports for a room (projector broken, no outlets, wrong schedule...).
-- Same shape as room_checkins (TODO-33): nobody writes the table directly, only the function
-- below does, and readers see counts through a view, never who reported.
--
-- Reports of kind 'wrong_schedule' are the raw material for admin corrections (backlog #18)
-- and the moderation queue (backlog #15). Until those exist they are read from this table.

create table public.room_reports (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms (id) on delete cascade,
  -- Null until sign-in exists (backlog #08): reports are anonymous for now.
  user_id uuid null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('occupied', 'projector', 'outlets', 'wrong_schedule', 'other')),
  note text null check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  -- Set by whoever fixes the problem; a resolved report no longer counts in room_recent_reports.
  resolved_at timestamptz null,
  constraint room_reports_resolved_after_created check (resolved_at is null or resolved_at >= created_at)
);

comment on table public.room_reports is
  'Problem reports per room. Holds user data: add it to the account deletion function '
  'when that exists (CLAUDE.md section 3.10, backlog #50). Read counts through room_recent_reports.';

create index room_reports_room_idx
  on public.room_reports (room_id, kind, created_at desc)
  where resolved_at is null;

alter table public.room_reports enable row level security;

-- Nobody reads the table directly, except a signed-in user reading their own rows.
-- Without sign-in auth.uid() is null, so this matches nothing.
create policy "Users can read their own reports"
  on public.room_reports
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- No insert, update or delete policies: writes go only through report_room_problem.
-- The privileges are revoked as well, so a direct write fails loudly.
revoke insert, update, delete, truncate on public.room_reports from anon, authenticated;

-- Files a report and returns its id.
-- Raises P0002 ("Room not found") for an unknown room, 22023 ("Invalid report") for an unknown
-- kind or a note over 500 characters, and PT429 ("Too many reports") when the same person
-- already sent the same kind of report for this room in the last 30 minutes.
-- Without sign-in "the same person" cannot be told apart, so the limit is per room and kind
-- for all anonymous reports together: a rough limit, until sign-in (backlog #08).
create or replace function public.report_room_problem(p_room_id text, p_kind text, p_note text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- The only place the limit is defined: one report of a kind per room and person in this time.
  c_window constant interval := interval '30 minutes';
  v_user uuid := auth.uid();
  v_note text := nullif(btrim(p_note), '');
  v_id uuid;
begin
  if not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'Room not found' using errcode = 'P0002';
  end if;

  if p_kind is null
     or p_kind not in ('occupied', 'projector', 'outlets', 'wrong_schedule', 'other')
     or char_length(v_note) > 500 then
    raise exception 'Invalid report' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.room_reports rr
    where rr.room_id = p_room_id
      and rr.kind = p_kind
      and rr.user_id is not distinct from v_user
      and rr.created_at > now() - c_window
  ) then
    raise exception 'Too many reports' using errcode = 'PT429';
  end if;

  insert into public.room_reports (room_id, user_id, kind, note)
  values (p_room_id, v_user, p_kind, v_note)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.report_room_problem(text, text, text) from public;
grant execute on function public.report_room_problem(text, text, text) to anon, authenticated;

-- How many unresolved reports each room has, per kind. Rooms without reports have no row.
-- 'occupied' only counts for 2 hours (it is about right now); the other kinds for 14 days.
-- It shows counts only, never user_id or the note. Runs with its owner's rights on purpose,
-- like room_checkin_counts, and is readable by authenticated only for the same reason.
create view public.room_recent_reports as
select
  r.room_id,
  r.kind,
  count(*)::int as report_count
from public.room_reports r
where r.resolved_at is null
  and r.created_at > now() - case r.kind when 'occupied' then interval '2 hours' else interval '14 days' end
group by r.room_id, r.kind;

revoke all on public.room_recent_reports from anon, authenticated;
grant select on public.room_recent_reports to authenticated;
