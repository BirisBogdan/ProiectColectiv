-- TODO-48 (backlog #45): announcements for a floor or the whole dorm (noise, a water cut, an
-- event). Read by the dorm's members; written only through post_announcement and
-- delete_announcement. Errors are raised with errcode P0001 and the error key as the message.

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms (id) on delete cascade,
  -- The floor it is for; null = the whole dorm.
  floor integer null,
  author_id uuid not null references auth.users (id) on delete cascade,
  category text not null
    constraint announcements_category check (category in (
      'noise', 'water', 'electricity', 'heating', 'event', 'lost_found', 'other'
    )),
  title text not null
    constraint announcements_title check (char_length(title) between 3 and 100),
  body text not null default ''
    constraint announcements_body check (char_length(body) <= 1000),
  -- "Anunț oficial": only a dorm_admin can set it (post_announcement).
  is_official boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  deleted_at timestamptz null,
  -- For the WhatsApp sync (TODO-58), so it needs no migration of this table later: where the
  -- announcement came from, and the id of the WhatsApp message it mirrors, so a message is never
  -- imported twice. Everything posted in the app is 'app' with no external_id.
  source text not null default 'app'
    constraint announcements_source check (source in ('app', 'whatsapp')),
  external_id text null unique,
  constraint announcements_expiry check (
    expires_at > created_at and expires_at <= created_at + interval '30 days'
  )
);

comment on table public.announcements is
  'Floor or dorm announcements (TODO-48). Read through dorm_announcements(), which shows the '
  'author by display name only. Holds user data (author_id): add it to the account deletion '
  'function when that exists (CLAUDE.md §3.10).';

create index announcements_dorm_idx on public.announcements (dorm_id, expires_at)
  where deleted_at is null;
create index announcements_author_idx on public.announcements (author_id, created_at desc);

alter table public.announcements enable row level security;

create policy "Dorm members and admins can read announcements"
  on public.announcements
  for select
  to authenticated
  using (public.is_dorm_member(dorm_id) or public.is_dorm_admin(dorm_id));

revoke all on public.announcements from anon;
revoke insert, update, delete, truncate on public.announcements from authenticated;

-- dorm_announcements ------------------------------------------------------------------------------
-- The visible announcements of the caller's dorm (not deleted, not expired), official ones
-- first, then the newest. p_floor_only: only those for the caller's floor and for the whole dorm
-- (a water cut for everyone concerns your floor too). The author appears only by display name.
-- can_delete: the caller is the author or the dorm_admin. Error: not_member.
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
    p.display_name,
    a.created_at,
    a.expires_at,
    (a.author_id = v_user or public.is_dorm_admin(a.dorm_id))
  from public.announcements a
  join public.profiles p on p.id = a.author_id
  where a.dorm_id = v_dorm_id
    and a.deleted_at is null
    and a.expires_at > now()
    and (not coalesce(p_floor_only, false) or a.floor is null or a.floor = v_floor)
  order by a.is_official desc, a.created_at desc;
end;
$$;

-- post_announcement -------------------------------------------------------------------------------
-- Posts for the caller's floor, or for the whole dorm (p_whole_dorm). Never for another floor.
-- p_duration_days: 1 to 30 (the UI offers 1, 3 and 7). Only a dorm_admin may set p_is_official.
-- At most 3 announcements per person in 24 hours. Returns the announcement as
-- dorm_announcements() shows it. Errors: not_member, invalid, not_dorm_admin,
-- too_many_announcements.
create or replace function public.post_announcement(
  p_category text,
  p_title text,
  p_body text,
  p_whole_dorm boolean,
  p_duration_days integer default 7,
  p_is_official boolean default false
)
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
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- At most this many announcements per person in 24 hours.
  c_max_per_day constant integer := 3;
  v_user uuid := (select auth.uid());
  v_room public.dorm_rooms%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  select r.* into v_room
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = v_user
    and m.left_at is null;

  if v_user is null or not found then
    raise exception 'not_member';
  end if;

  if p_category is null
     or p_category not in ('noise', 'water', 'electricity', 'heating', 'event', 'lost_found', 'other')
     or char_length(v_title) not between 3 and 100
     or char_length(v_body) > 1000
     or p_whole_dorm is null
     or p_duration_days is null
     or p_duration_days not between 1 and 30 then
    raise exception 'invalid';
  end if;

  if coalesce(p_is_official, false) and not public.is_dorm_admin(v_room.dorm_id) then
    raise exception 'not_dorm_admin';
  end if;

  perform 1 from public.profiles p where p.id = v_user for update;

  if (
    select count(*)
    from public.announcements a
    where a.author_id = v_user
      and a.created_at > now() - interval '24 hours'
  ) >= c_max_per_day then
    raise exception 'too_many_announcements';
  end if;

  insert into public.announcements (dorm_id, floor, author_id, category, title, body, is_official, expires_at)
  values (
    v_room.dorm_id,
    case when p_whole_dorm then null else v_room.floor end,
    v_user,
    p_category,
    v_title,
    v_body,
    coalesce(p_is_official, false),
    now() + make_interval(days => p_duration_days)
  )
  returning announcements.id into v_id;

  return query select * from public.dorm_announcements(false) d where d.id = v_id;
end;
$$;

-- delete_announcement -----------------------------------------------------------------------------
-- Hides an announcement (deleted_at; the row stays). The author or the dorm_admin of its dorm.
-- Errors: not_found (unknown, already deleted, or another dorm's), not_allowed.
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
  if not (v_row.author_id = v_user or public.is_dorm_admin(v_row.dorm_id)) then
    raise exception 'not_allowed';
  end if;

  update public.announcements set deleted_at = now() where id = v_row.id;
end;
$$;

revoke all on function public.dorm_announcements(boolean) from public, anon;
revoke all on function public.post_announcement(text, text, text, boolean, integer, boolean) from public, anon;
revoke all on function public.delete_announcement(uuid) from public, anon;
grant execute on function public.dorm_announcements(boolean) to authenticated;
grant execute on function public.post_announcement(text, text, text, boolean, integer, boolean) to authenticated;
grant execute on function public.delete_announcement(uuid) to authenticated;
