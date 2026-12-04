-- TODO-42: the core of Module C (Dorm Manager): dorms, rooms, members, laundry machines and
-- roles, plus the helper functions that the RLS of every later dorm table uses.
-- Builds on profiles (TODO-41) for the roommates' display names.

-- Tables ---------------------------------------------------------------------------------------

create table public.dorms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint dorms_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  campus text not null
    constraint dorms_campus check (campus in ('hasdeu', 'economica')),
  created_at timestamptz not null default now()
);

create table public.dorm_rooms (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms (id) on delete cascade,
  number text not null,
  floor integer not null,
  capacity integer not null
    constraint dorm_rooms_capacity check (capacity between 1 and 6),
  constraint dorm_rooms_number_unique unique (dorm_id, number)
);

create table public.dorm_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  dorm_room_id uuid not null references public.dorm_rooms (id) on delete cascade,
  joined_at timestamptz not null default now(),
  -- Set when the person leaves the room (TODO-43); the row stays as history.
  left_at timestamptz null,
  constraint dorm_members_left_after_joined check (left_at is null or left_at >= joined_at)
);

comment on table public.dorm_members is
  'Who lives in which dorm room. Joining is only through an invite code (TODO-43): there is '
  'no insert policy. Holds user data: deleted with the auth user (on delete cascade); add it '
  'to the account deletion function when that exists (CLAUDE.md §3.10).';

-- One active membership per person.
create unique index dorm_members_one_active_per_user
  on public.dorm_members (user_id)
  where left_at is null;

create index dorm_members_room_active_idx
  on public.dorm_members (dorm_room_id)
  where left_at is null;

create table public.laundry_machines (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms (id) on delete cascade,
  label text not null,
  kind text not null
    constraint laundry_machines_kind check (kind in ('washer', 'dryer')),
  status text not null default 'working'
    constraint laundry_machines_status check (status in ('working', 'out_of_order', 'retired')),
  constraint laundry_machines_label_unique unique (dorm_id, label)
);

-- Roles live here, never in client-editable user_metadata (CLAUDE.md §3.1). Everyone is a
-- student by default; this table only holds the extra roles.
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null
    constraint user_roles_role check (role in ('admin', 'dorm_admin')),
  dorm_id uuid null references public.dorms (id) on delete cascade,
  -- A dorm_admin always belongs to one dorm; an admin is app-wide.
  constraint user_roles_dorm_scope check (
    (role = 'dorm_admin' and dorm_id is not null) or (role = 'admin' and dorm_id is null)
  ),
  constraint user_roles_unique unique nulls not distinct (user_id, role, dorm_id)
);

comment on table public.user_roles is
  'Extra roles (admin, dorm_admin per dorm). Granted only by the database owner for now '
  '(OQ-3: who the dorm administrators are). Deleted with the auth user.';

-- Helper functions -----------------------------------------------------------------------------
-- security definer, so RLS policies can use them without being blocked by the RLS of the
-- tables they read. They only ever answer about the calling user (auth.uid()).

create or replace function public.my_dorm_room_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.dorm_room_id
  from public.dorm_members m
  where m.user_id = (select auth.uid())
    and m.left_at is null;
$$;

create or replace function public.my_dorm_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.dorm_id
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = (select auth.uid())
    and m.left_at is null;
$$;

create or replace function public.is_dorm_member(p_dorm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.my_dorm_id() = p_dorm_id, false);
$$;

create or replace function public.is_dorm_admin(p_dorm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = 'dorm_admin'
      and ur.dorm_id = p_dorm_id
  );
$$;

-- The caller's active roommates, by display name only: never an email or a user id.
create or replace function public.my_roommates()
returns table (display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name
  from public.dorm_members m
  join public.profiles p on p.id = m.user_id
  where m.dorm_room_id = public.my_dorm_room_id()
    and m.left_at is null
    and m.user_id <> (select auth.uid())
  order by p.display_name;
$$;

revoke all on function public.my_dorm_room_id() from public, anon;
revoke all on function public.my_dorm_id() from public, anon;
revoke all on function public.is_dorm_member(uuid) from public, anon;
revoke all on function public.is_dorm_admin(uuid) from public, anon;
revoke all on function public.my_roommates() from public, anon;
grant execute on function public.my_dorm_room_id() to authenticated;
grant execute on function public.my_dorm_id() to authenticated;
grant execute on function public.is_dorm_member(uuid) to authenticated;
grant execute on function public.is_dorm_admin(uuid) to authenticated;
grant execute on function public.my_roommates() to authenticated;

-- RLS --------------------------------------------------------------------------------------------

alter table public.dorms enable row level security;
alter table public.dorm_rooms enable row level security;
alter table public.dorm_members enable row level security;
alter table public.laundry_machines enable row level security;
alter table public.user_roles enable row level security;

-- Any signed-in user may see which dorms exist (to show the name on "join with a code").
create policy "Authenticated users can read dorms"
  on public.dorms
  for select
  to authenticated
  using (true);

-- Rooms and machines: the dorm's members, and its dorm_admin.
create policy "Dorm members and admins can read dorm rooms"
  on public.dorm_rooms
  for select
  to authenticated
  using (public.is_dorm_member(dorm_id) or public.is_dorm_admin(dorm_id));

create policy "Dorm members and admins can read laundry machines"
  on public.laundry_machines
  for select
  to authenticated
  using (public.is_dorm_member(dorm_id) or public.is_dorm_admin(dorm_id));

-- Members: only your own rows. Roommates are seen through my_roommates(), by name only.
-- No insert policy: joining is only through the invite code function (TODO-43).
create policy "Users can read their own memberships"
  on public.dorm_members
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can read their own roles"
  on public.user_roles
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- No write policies anywhere: rooms, machines and roles are managed by the owner (seed,
-- migrations), memberships by the functions of TODO-43, machine status by TODO-45.
-- The privileges are revoked as well, so a direct write fails loudly.
revoke insert, update, delete, truncate on
  public.dorms, public.dorm_rooms, public.dorm_members, public.laundry_machines, public.user_roles
  from anon, authenticated;
