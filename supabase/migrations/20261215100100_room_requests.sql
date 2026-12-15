-- TODO-69 (backlog #38): room booking requests submitted by students and reviewed by faculty
-- admins (TODO-70). A student never reserves a room directly; only a `faculty_admin` approves a
-- request. Approved requests may never overlap on the same room (enforced by a GiST exclusion
-- constraint, like laundry_bookings in CLAUDE.md §3.7). Pending requests may overlap so the
-- faculty admin decides which one wins.
--
-- Also updates `delete_my_account()` (TODO-62) in the same migration so `room_requests` rows
-- requested by a deleted user are removed (freeing any approved room) and `decided_by` is
-- anonymised to null.

create extension if not exists btree_gist with schema extensions;

-- 1. Table ---------------------------------------------------------------------------------------

create table public.room_requests (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms (id) on delete cascade,
  -- Copied from the room's building at insert time so RLS stays simple and fast.
  faculty_id text not null references public.faculties (id) on delete restrict,
  requested_by uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  attendees integer not null
    constraint room_requests_attendees check (attendees >= 1),
  reason text not null
    constraint room_requests_reason_length check (char_length(reason) between 20 and 500),
  -- 'expired' is never stored here: it is computed on read as pending with starts_at <= now().
  status text not null default 'pending'
    constraint room_requests_status check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid null references auth.users (id) on delete set null,
  decided_at timestamptz null,
  decision_note text null
    constraint room_requests_decision_note_length check (
      decision_note is null or char_length(decision_note) <= 500
    ),
  student_seen_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint room_requests_time_order check (starts_at < ends_at),
  constraint room_requests_no_approved_overlap exclude using gist (
    room_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'approved')
);

comment on table public.room_requests is
  'Student requests to use a faculty room (TODO-69). Holds user data: requested_by is deleted '
  'by delete_my_account (freeing any approved room) and decided_by is anonymised to null. '
  'Clients never write directly: every write goes through SQL functions.';

create index room_requests_requested_by_idx
  on public.room_requests (requested_by, created_at desc);

create index room_requests_faculty_status_idx
  on public.room_requests (faculty_id, status, starts_at);

create index room_requests_room_approved_idx
  on public.room_requests (room_id, starts_at)
  where status = 'approved';

-- 2. RLS -----------------------------------------------------------------------------------------

alter table public.room_requests enable row level security;

create policy "Students can read their own room requests"
  on public.room_requests
  for select
  to authenticated
  using (requested_by = (select auth.uid()));

create policy "Faculty admins can read their faculty room requests"
  on public.room_requests
  for select
  to authenticated
  using (public.is_faculty_admin(faculty_id));

-- No direct writes from clients; every write goes through the security definer functions.
revoke all on public.room_requests from anon;
revoke insert, update, delete, truncate on public.room_requests from authenticated;

-- 3. Schedule overlap helper (shared with TODO-70) -----------------------------------------------

-- True when p_room_id has at least one scheduled class overlapping [p_starts_at, p_ends_at) in
-- Europe/Bucharest, taking teaching_periods and week parity into account (same rules as
-- room_status). Outside teaching periods (teaching_week is null) returns false.
create or replace function public.room_has_scheduled_class(
  p_room_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  c_tz constant text := 'Europe/Bucharest';
  v_local_start timestamp;
  v_local_end timestamp;
  v_week integer;
  v_parity text;
  v_day smallint;
begin
  if p_room_id is null or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    return false;
  end if;

  v_week := public.teaching_week(p_starts_at);
  if v_week is null then
    return false;
  end if;

  v_local_start := p_starts_at at time zone c_tz;
  v_local_end := p_ends_at at time zone c_tz;
  v_parity := case when v_week % 2 = 1 then 'odd' else 'even' end;
  v_day := extract(isodow from v_local_start)::smallint;

  return exists (
    select 1
    from public.room_schedule rs
    where rs.room_id = p_room_id
      and rs.day = v_day
      and rs.parity in ('all', v_parity)
      and rs.start_time < v_local_end::time
      and rs.end_time > v_local_start::time
  );
end;
$$;

revoke all on function public.room_has_scheduled_class(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.room_has_scheduled_class(text, timestamptz, timestamptz) to authenticated;

-- 4. Student SQL functions -----------------------------------------------------------------------

-- Submits a room request as a student.
-- Raises P0001 with distinct error keys:
--   not_signed_in | not_student | room_not_found | invalid_reason | invalid_attendees |
--   over_capacity | invalid_time | too_soon | too_far | too_long | outside_hours |
--   room_has_class | room_taken | too_many_pending
create or replace function public.create_room_request(
  p_room_id text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_attendees integer,
  p_reason text
)
returns table (
  id uuid,
  room_id text,
  room_code text,
  building_name text,
  faculty_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  attendees integer,
  reason text,
  status text,
  effective_status text,
  decision_note text,
  decided_at timestamptz,
  student_seen_at timestamptz,
  created_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- All request rules live in one place: demo, de confirmat cu decanatul.
  c_tz constant text := 'Europe/Bucharest';
  c_min_lead constant interval := interval '24 hours'; -- demo, de confirmat cu decanatul
  c_max_ahead constant interval := interval '30 days'; -- demo, de confirmat cu decanatul
  c_max_duration constant interval := interval '4 hours'; -- demo, de confirmat cu decanatul
  c_opens_at constant time := time '08:00'; -- demo, de confirmat cu decanatul
  c_closes_at constant time := time '22:00'; -- demo, de confirmat cu decanatul
  c_max_pending constant integer := 3; -- demo, de confirmat cu decanatul

  v_user uuid := (select auth.uid());
  v_email text;
  v_now timestamptz := now();
  v_room_code text;
  v_capacity integer;
  v_building_name text;
  v_faculty_id text;
  v_reason text;
  v_local_start timestamp;
  v_local_end timestamp;
  v_pending_count integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;

  select u.email into v_email
  from auth.users u
  where u.id = v_user;

  if not public.is_student_email(v_email) then
    raise exception 'not_student' using errcode = 'P0001';
  end if;

  select r.code, r.capacity, b.name, b.faculty
  into v_room_code, v_capacity, v_building_name, v_faculty_id
  from public.rooms r
  join public.buildings b on b.id = r.building_id
  where r.id = p_room_id;

  if not found then
    raise exception 'room_not_found' using errcode = 'P0001';
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) < 20 or char_length(v_reason) > 500 then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;

  if p_attendees is null or p_attendees < 1 then
    raise exception 'invalid_attendees' using errcode = 'P0001';
  end if;

  if v_capacity is not null and p_attendees > v_capacity then
    raise exception 'over_capacity' using errcode = 'P0001';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'invalid_time' using errcode = 'P0001';
  end if;

  if p_starts_at < v_now + c_min_lead then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;

  if p_starts_at > v_now + c_max_ahead then
    raise exception 'too_far' using errcode = 'P0001';
  end if;

  if p_ends_at - p_starts_at > c_max_duration then
    raise exception 'too_long' using errcode = 'P0001';
  end if;

  v_local_start := p_starts_at at time zone c_tz;
  v_local_end := p_ends_at at time zone c_tz;

  if v_local_start::date <> v_local_end::date
     or v_local_start::time < c_opens_at
     or v_local_end::time > c_closes_at then
    raise exception 'outside_hours' using errcode = 'P0001';
  end if;

  if public.room_has_scheduled_class(p_room_id, p_starts_at, p_ends_at) then
    raise exception 'room_has_class' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.room_requests rr
    where rr.room_id = p_room_id
      and rr.status = 'approved'
      and tstzrange(rr.starts_at, rr.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    raise exception 'room_taken' using errcode = 'P0001';
  end if;

  -- Serialize per student so concurrent calls cannot exceed the active pending limit.
  perform 1 from public.profiles p where p.id = v_user for update;

  select count(*)::integer
  into v_pending_count
  from public.room_requests rr
  where rr.requested_by = v_user
    and rr.status = 'pending'
    and rr.starts_at > v_now;

  if v_pending_count >= c_max_pending then
    raise exception 'too_many_pending' using errcode = 'P0001';
  end if;

  return query
  insert into public.room_requests as rr (
    room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason
  )
  values (
    p_room_id, v_faculty_id, v_user, p_starts_at, p_ends_at, p_attendees, v_reason
  )
  returning
    rr.id,
    rr.room_id,
    v_room_code,
    v_building_name,
    rr.faculty_id,
    rr.starts_at,
    rr.ends_at,
    rr.attendees,
    rr.reason,
    rr.status,
    rr.status as effective_status,
    rr.decision_note,
    rr.decided_at,
    rr.student_seen_at,
    rr.created_at;
end;
$$;

-- Cancels one of the caller's own requests while it is pending or approved, before starts_at.
-- Raises P0001 with: not_found | invalid_status | already_started.
create or replace function public.cancel_my_room_request(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_status text;
  v_starts_at timestamptz;
begin
  if v_user is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  select rr.status, rr.starts_at
  into v_status, v_starts_at
  from public.room_requests rr
  where rr.id = p_id
    and rr.requested_by = v_user
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if v_status not in ('pending', 'approved') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;

  if v_starts_at <= now() then
    raise exception 'already_started' using errcode = 'P0001';
  end if;

  update public.room_requests
  set status = 'cancelled'
  where id = p_id;
end;
$$;

-- Lists the caller's own room requests, newest first, with computed effective_status ('expired'
-- when pending and starts_at <= now()) and room/building labels.
create or replace function public.my_room_requests()
returns table (
  id uuid,
  room_id text,
  room_code text,
  building_name text,
  faculty_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  attendees integer,
  reason text,
  status text,
  effective_status text,
  decision_note text,
  decided_at timestamptz,
  student_seen_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    rr.id,
    rr.room_id,
    r.code as room_code,
    b.name as building_name,
    rr.faculty_id,
    rr.starts_at,
    rr.ends_at,
    rr.attendees,
    rr.reason,
    rr.status,
    case
      when rr.status = 'pending' and rr.starts_at <= now() then 'expired'
      else rr.status
    end as effective_status,
    rr.decision_note,
    rr.decided_at,
    rr.student_seen_at,
    rr.created_at
  from public.room_requests rr
  join public.rooms r on r.id = rr.room_id
  join public.buildings b on b.id = r.building_id
  where rr.requested_by = (select auth.uid())
  order by rr.created_at desc, rr.id desc;
$$;

-- Marks all admin-decided requests of the caller as seen (for the unread badge in TODO-74).
create or replace function public.mark_my_room_requests_seen()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.room_requests
  set student_seen_at = now()
  where requested_by = (select auth.uid())
    and student_seen_at is null
    and decided_at is not null;
$$;

revoke all on function public.create_room_request(text, timestamptz, timestamptz, integer, text) from public, anon;
revoke all on function public.cancel_my_room_request(uuid) from public, anon;
revoke all on function public.my_room_requests() from public, anon;
revoke all on function public.mark_my_room_requests_seen() from public, anon;

grant execute on function public.create_room_request(text, timestamptz, timestamptz, integer, text) to authenticated;
grant execute on function public.cancel_my_room_request(uuid) to authenticated;
grant execute on function public.my_room_requests() to authenticated;
grant execute on function public.mark_my_room_requests_seen() to authenticated;

-- 5. Update delete_my_account() (TODO-62 + TODO-69 step 7) ---------------------------------------
-- Deletes room requests submitted by the leaving user (freeing any approved room) and anonymises
-- decided_by when an administrator deletes their account.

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
  -- Room requests of the student are removed; if one was approved, the room becomes free again.
  delete from public.room_requests where requested_by = v_user;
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
  update public.room_requests set decided_by = null where decided_by = v_user;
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
