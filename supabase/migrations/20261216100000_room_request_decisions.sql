-- TODO-70 (backlog #38, #18): the faculty admin's side of room requests: approve, reject, take
-- back an approval, and the list the admin page reads (TODO-75).
--
-- Every function checks is_faculty_admin() on the request's faculty (TODO-68). Allowed moves:
-- pending -> approved | rejected, approved -> cancelled. Nothing else.
-- Expected problems are raised as P0001 with the key as the message:
--   not_signed_in | not_faculty_admin | not_found | not_pending | not_approved | started |
--   note_required | room_has_class | room_taken

-- 1. Shared checks (internal) --------------------------------------------------------------------

-- Locks the request and returns it, after checking that the caller may decide on it.
create or replace function public.lock_room_request_for_decision(p_id uuid)
returns public.room_requests
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_request public.room_requests;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  -- Before looking the request up, so a student cannot find out which ids exist.
  if not exists (select 1 from public.my_admin_faculties()) then
    raise exception 'not_faculty_admin' using errcode = 'P0001';
  end if;

  select rr.* into v_request
  from public.room_requests rr
  where rr.id = p_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if not public.is_faculty_admin(v_request.faculty_id) then
    raise exception 'not_faculty_admin' using errcode = 'P0001';
  end if;

  return v_request;
end;
$$;

-- The trimmed note, or note_required: the student has to know why the answer is no.
create or replace function public.required_decision_note(p_note text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_min_length constant integer := 5; -- same as DECISION_NOTE_MIN in the app
  v_note text := btrim(coalesce(p_note, ''));
begin
  if char_length(v_note) < c_min_length then
    raise exception 'note_required' using errcode = 'P0001';
  end if;
  return v_note;
end;
$$;

-- 2. Decisions -----------------------------------------------------------------------------------

-- Approves a pending request and rejects the other pending requests that overlap it on the same
-- room. Returns how many were rejected that way.
create or replace function public.approve_room_request(p_id uuid, p_note text default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_auto_note constant text := 'Sala a fost aprobată pentru o altă cerere în acest interval.';
  v_request public.room_requests;
  v_auto_rejected integer;
begin
  -- One approval at a time per room. The room is locked before the request, in every approval,
  -- so two admins approving overlapping requests wait for each other instead of deadlocking.
  -- "no key update" still lets students send requests for the room meanwhile.
  perform 1
  from public.rooms r
  where r.id = (
      select rr.room_id
      from public.room_requests rr
      where rr.id = p_id and public.is_faculty_admin(rr.faculty_id)
    )
  for no key update;

  v_request := public.lock_room_request_for_decision(p_id);

  if v_request.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;

  if v_request.starts_at <= now() then
    raise exception 'started' using errcode = 'P0001';
  end if;

  -- Checked again: an import may have changed the timetable since the request was sent.
  if public.room_has_scheduled_class(v_request.room_id, v_request.starts_at, v_request.ends_at) then
    raise exception 'room_has_class' using errcode = 'P0001';
  end if;

  begin
    update public.room_requests
    set status = 'approved',
        decided_by = (select auth.uid()),
        decided_at = now(),
        decision_note = nullif(btrim(p_note), ''),
        student_seen_at = null
    where id = p_id;
  exception
    -- room_requests_no_approved_overlap (TODO-69) is the rule; this only names the refusal.
    when exclusion_violation then
      raise exception 'room_taken' using errcode = 'P0001';
  end;

  -- Expired requests (already started) are left as they are.
  update public.room_requests rr
  set status = 'rejected',
      decided_by = (select auth.uid()),
      decided_at = now(),
      decision_note = c_auto_note,
      student_seen_at = null
  where rr.room_id = v_request.room_id
    and rr.id <> p_id
    and rr.status = 'pending'
    and rr.starts_at > now()
    and tstzrange(rr.starts_at, rr.ends_at, '[)')
      && tstzrange(v_request.starts_at, v_request.ends_at, '[)');
  get diagnostics v_auto_rejected = row_count;

  return v_auto_rejected;
end;
$$;

-- Rejects a pending request; the note is required.
create or replace function public.reject_room_request(p_id uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_request public.room_requests := public.lock_room_request_for_decision(p_id);
  v_note text := public.required_decision_note(p_note);
begin
  if v_request.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0001';
  end if;

  if v_request.starts_at <= now() then
    raise exception 'started' using errcode = 'P0001';
  end if;

  update public.room_requests
  set status = 'rejected',
      decided_by = (select auth.uid()),
      decided_at = now(),
      decision_note = v_note,
      student_seen_at = null
  where id = p_id;
end;
$$;

-- Takes back an approval (the room is needed elsewhere); the note is required. The room is free
-- again: the requests rejected when this one was approved stay rejected.
create or replace function public.cancel_approved_room_request(p_id uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_request public.room_requests := public.lock_room_request_for_decision(p_id);
  v_note text := public.required_decision_note(p_note);
begin
  if v_request.status <> 'approved' then
    raise exception 'not_approved' using errcode = 'P0001';
  end if;

  update public.room_requests
  set status = 'cancelled',
      decided_by = (select auth.uid()),
      decided_at = now(),
      decision_note = v_note,
      student_seen_at = null
  where id = p_id;
end;
$$;

-- 3. The admin's list ----------------------------------------------------------------------------

-- The requests for the rooms of the caller's faculties: pending first, then the nearest in time.
-- p_status filters on effective_status ('expired' included); p_from (inclusive) and p_to
-- (exclusive) filter on starts_at. The student appears by display_name only, never by email.
-- overlapping_pending: other requests still waiting for the same room and interval.
-- schedule_unknown: the day is outside the teaching periods, so room_status would be 'unknown'
-- and "no class" proves nothing (CLAUDE.md §6).
create or replace function public.admin_room_requests(
  p_status text default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  id uuid,
  room_id text,
  room_code text,
  capacity integer,
  building_id text,
  building_name text,
  faculty_id text,
  student_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  attendees integer,
  reason text,
  status text,
  effective_status text,
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz,
  overlapping_pending integer,
  schedule_unknown boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.my_admin_faculties()) then
    raise exception 'not_faculty_admin' using errcode = 'P0001';
  end if;

  return query
  select
    rr.id,
    rr.room_id,
    r.code,
    r.capacity,
    b.id,
    b.name,
    rr.faculty_id,
    coalesce(p.display_name, ''),
    rr.starts_at,
    rr.ends_at,
    rr.attendees,
    rr.reason,
    rr.status,
    e.effective_status,
    rr.decision_note,
    rr.decided_at,
    rr.created_at,
    (
      select count(*)::integer
      from public.room_requests other
      where other.room_id = rr.room_id
        and other.id <> rr.id
        and other.status = 'pending'
        and other.starts_at > now()
        and tstzrange(other.starts_at, other.ends_at, '[)')
          && tstzrange(rr.starts_at, rr.ends_at, '[)')
    ),
    public.teaching_week(rr.starts_at) is null
  from public.room_requests rr
  join public.rooms r on r.id = rr.room_id
  join public.buildings b on b.id = r.building_id
  left join public.profiles p on p.id = rr.requested_by
  cross join lateral (
    select case
      when rr.status = 'pending' and rr.starts_at <= now() then 'expired'
      else rr.status
    end as effective_status
  ) e
  where rr.faculty_id in (select public.my_admin_faculties())
    and (p_status is null or e.effective_status = p_status)
    and (p_from is null or rr.starts_at >= p_from)
    and (p_to is null or rr.starts_at < p_to)
  order by (e.effective_status = 'pending') desc, rr.starts_at, rr.created_at, rr.id;
end;
$$;

-- 4. Privileges ----------------------------------------------------------------------------------

revoke all on function public.lock_room_request_for_decision(uuid) from public, anon, authenticated;
revoke all on function public.required_decision_note(text) from public, anon, authenticated;
revoke all on function public.approve_room_request(uuid, text) from public, anon;
revoke all on function public.reject_room_request(uuid, text) from public, anon;
revoke all on function public.cancel_approved_room_request(uuid, text) from public, anon;
revoke all on function public.admin_room_requests(text, timestamptz, timestamptz) from public, anon;

grant execute on function public.approve_room_request(uuid, text) to authenticated;
grant execute on function public.reject_room_request(uuid, text) to authenticated;
grant execute on function public.cancel_approved_room_request(uuid, text) to authenticated;
grant execute on function public.admin_room_requests(text, timestamptz, timestamptz) to authenticated;
