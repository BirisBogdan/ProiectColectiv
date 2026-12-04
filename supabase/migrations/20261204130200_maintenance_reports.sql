-- TODO-46 (backlog #43): maintenance reports to the dorm administration: a category, a
-- description, an optional photo, and a status the author can follow (sent, in_progress,
-- resolved). The automatic email to the administrator is TODO-47.
--
-- Who sees what: the author sees their own reports, the dorm_admin sees all of their dorm's.
-- Other residents see none in the MVP: a report can describe someone's room.
-- Errors are raised with errcode P0001 and the error key as the message, like TODO-43.

create table public.maintenance_reports (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms (id) on delete cascade,
  -- The author's room when the report is about it; null for common spaces.
  dorm_room_id uuid null references public.dorm_rooms (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null
    constraint maintenance_reports_category check (category in (
      'plumbing', 'electrical', 'heating', 'furniture', 'internet', 'laundry', 'cleaning', 'other'
    )),
  description text not null
    constraint maintenance_reports_description check (char_length(description) between 10 and 1000),
  -- Where, for common spaces ("baia de la etajul 2").
  location text null
    constraint maintenance_reports_location check (char_length(location) <= 200),
  -- {dorm_id}/{report_id}.jpg in the private bucket maintenance-photos; set by attach_report_photo.
  photo_path text null,
  status text not null default 'sent'
    constraint maintenance_reports_status check (status in ('sent', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  resolved_at timestamptz null,
  constraint maintenance_reports_resolved check ((status = 'resolved') = (resolved_at is not null))
);

comment on table public.maintenance_reports is
  'Maintenance reports to the dorm administration (TODO-46). Written only by '
  'create_maintenance_report, attach_report_photo and set_report_status. Holds user data: add it '
  '(and its photos) to the account deletion function when that exists (CLAUDE.md §3.10).';

create index maintenance_reports_user_idx on public.maintenance_reports (user_id, created_at desc);
create index maintenance_reports_dorm_idx on public.maintenance_reports (dorm_id, created_at desc);

alter table public.maintenance_reports enable row level security;

create policy "Authors and dorm admins can read reports"
  on public.maintenance_reports
  for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_dorm_admin(dorm_id));

revoke all on public.maintenance_reports from anon;
revoke insert, update, delete, truncate on public.maintenance_reports from authenticated;

-- The photo bucket --------------------------------------------------------------------------------
-- Private, 5 MB, JPEG / PNG / WebP only (Supabase Storage enforces the size and the type).
-- EXIF is stripped in the browser before the upload (TODO-53, CLAUDE.md §5).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maintenance-photos', 'maintenance-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The path of a report's photo is exactly {dorm_id}/{report_id}.jpg, so a policy can tell from
-- the name alone which report the file belongs to.
create policy "Authors can upload the photo of their report"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'maintenance-photos'
    and exists (
      select 1
      from public.maintenance_reports r
      where r.user_id = (select auth.uid())
        and name = r.dorm_id::text || '/' || r.id::text || '.jpg'
    )
  );

-- Replacing the photo ("Reîncearcă" uploads again with upsert).
create policy "Authors can replace the photo of their report"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'maintenance-photos'
    and exists (
      select 1
      from public.maintenance_reports r
      where r.user_id = (select auth.uid())
        and name = r.dorm_id::text || '/' || r.id::text || '.jpg'
    )
  )
  with check (
    bucket_id = 'maintenance-photos'
    and exists (
      select 1
      from public.maintenance_reports r
      where r.user_id = (select auth.uid())
        and name = r.dorm_id::text || '/' || r.id::text || '.jpg'
    )
  );

create policy "Authors and dorm admins can see report photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'maintenance-photos'
    and exists (
      select 1
      from public.maintenance_reports r
      where name = r.dorm_id::text || '/' || r.id::text || '.jpg'
        and (r.user_id = (select auth.uid()) or public.is_dorm_admin(r.dorm_id))
    )
  );

-- create_maintenance_report -----------------------------------------------------------------------
-- Files a report for the caller's dorm. The dorm and the room come from the caller's active
-- membership, never from parameters. p_in_my_room: about the caller's room (location ignored);
-- otherwise a common space, described by p_location.
-- Errors: not_member, invalid (unknown category, description not 10-1000 characters after
-- trimming, location over 200), too_many_reports (5 in the last 24 hours).
-- Returns the report in the MaintenanceReport shape of the UI.
create or replace function public.create_maintenance_report(
  p_category text,
  p_description text,
  p_location text default null,
  p_in_my_room boolean default true
)
returns table (
  id uuid,
  category text,
  description text,
  location text,
  room_number text,
  photo_path text,
  status text,
  created_at timestamptz,
  status_changed_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- At most this many reports per person in 24 hours.
  c_max_per_day constant integer := 5;
  v_user uuid := (select auth.uid());
  v_room public.dorm_rooms%rowtype;
  v_description text := btrim(coalesce(p_description, ''));
  v_location text := nullif(btrim(coalesce(p_location, '')), '');
  v_in_my_room boolean := coalesce(p_in_my_room, true);
  v_report public.maintenance_reports%rowtype;
begin
  select r.* into v_room
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = v_user
    and m.left_at is null;

  if v_user is null or not found then
    raise exception 'not_member';
  end if;

  if v_in_my_room then
    v_location := null;
  end if;

  if p_category is null
     or p_category not in ('plumbing', 'electrical', 'heating', 'furniture', 'internet', 'laundry', 'cleaning', 'other')
     or char_length(v_description) not between 10 and 1000
     or coalesce(char_length(v_location), 0) > 200 then
    raise exception 'invalid';
  end if;

  -- One report at a time per person, so parallel calls cannot get around the limit.
  perform 1 from public.profiles p where p.id = v_user for update;

  if (
    select count(*)
    from public.maintenance_reports mr
    where mr.user_id = v_user
      and mr.created_at > now() - interval '24 hours'
  ) >= c_max_per_day then
    raise exception 'too_many_reports';
  end if;

  insert into public.maintenance_reports (dorm_id, dorm_room_id, user_id, category, description, location)
  values (
    v_room.dorm_id,
    case when v_in_my_room then v_room.id end,
    v_user,
    p_category,
    v_description,
    v_location
  )
  returning * into v_report;

  return query
  select v_report.id, v_report.category, v_report.description, v_report.location,
         case when v_in_my_room then v_room.number end, v_report.photo_path, v_report.status,
         v_report.created_at, v_report.status_changed_at;
end;
$$;

-- attach_report_photo -----------------------------------------------------------------------------
-- After the upload: records the photo on the report. Only the author, only the report's own
-- path, and only if the file is really in the bucket. Errors: not_found (not your report),
-- invalid_path, photo_missing.
create or replace function public.attach_report_photo(p_report_id uuid, p_path text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_report public.maintenance_reports%rowtype;
begin
  select * into v_report
  from public.maintenance_reports r
  where r.id = p_report_id
    and r.user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'not_found';
  end if;
  if p_path is distinct from v_report.dorm_id::text || '/' || v_report.id::text || '.jpg' then
    raise exception 'invalid_path';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'maintenance-photos' and o.name = p_path
  ) then
    raise exception 'photo_missing';
  end if;

  update public.maintenance_reports set photo_path = p_path where id = v_report.id;
end;
$$;

-- set_report_status -------------------------------------------------------------------------------
-- Moves a report forward. Only the dorm_admin of the report's dorm. Allowed:
-- sent -> in_progress -> resolved, and sent -> resolved; never backwards.
-- Errors: not_found, not_dorm_admin, invalid_transition.
create or replace function public.set_report_status(p_report_id uuid, p_status text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_report public.maintenance_reports%rowtype;
begin
  select * into v_report from public.maintenance_reports r where r.id = p_report_id for update;

  if not found then
    raise exception 'not_found';
  end if;
  if not public.is_dorm_admin(v_report.dorm_id) then
    raise exception 'not_dorm_admin';
  end if;
  if not (
    (v_report.status = 'sent' and p_status in ('in_progress', 'resolved'))
    or (v_report.status = 'in_progress' and p_status = 'resolved')
  ) then
    raise exception 'invalid_transition';
  end if;

  update public.maintenance_reports
  set status = p_status,
      status_changed_at = now(),
      resolved_at = case when p_status = 'resolved' then now() end
  where id = v_report.id;
end;
$$;

revoke all on function public.create_maintenance_report(text, text, text, boolean) from public, anon;
revoke all on function public.attach_report_photo(uuid, text) from public, anon;
revoke all on function public.set_report_status(uuid, text) from public, anon;
grant execute on function public.create_maintenance_report(text, text, text, boolean) to authenticated;
grant execute on function public.attach_report_photo(uuid, text) to authenticated;
grant execute on function public.set_report_status(uuid, text) to authenticated;
