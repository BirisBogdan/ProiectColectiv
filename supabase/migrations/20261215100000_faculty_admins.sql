-- TODO-68 (backlog #08 extended, OQ-4): faculty administrator accounts (`faculty_admin`),
-- staff allowlist, updated before-user-created auth hook, role sync triggers, and helper
-- functions `is_faculty_admin` and `my_admin_faculties`.
--
-- Students still sign up freely with any `@stud.ubbcluj.ro` address. Staff addresses are NOT
-- opened for the whole `@ubbcluj.ro` domain: only email addresses explicitly present in
-- `public.staff_allowlist` may create an account and receive their faculty role.

-- 1. Extend user_roles with faculty_admin and faculty_id -----------------------------------------

alter table public.user_roles
  add column faculty_id text null references public.faculties (id) on delete cascade;

alter table public.user_roles
  drop constraint user_roles_role,
  add constraint user_roles_role check (role in ('admin', 'dorm_admin', 'faculty_admin'));

alter table public.user_roles
  drop constraint user_roles_dorm_scope,
  add constraint user_roles_scope check (
    (role = 'admin' and dorm_id is null and faculty_id is null)
    or (role = 'dorm_admin' and dorm_id is not null and faculty_id is null)
    or (role = 'faculty_admin' and faculty_id is not null and dorm_id is null)
  );

alter table public.user_roles
  drop constraint user_roles_unique,
  add constraint user_roles_unique unique nulls not distinct (user_id, role, dorm_id, faculty_id);

comment on table public.user_roles is
  'Extra roles (admin, dorm_admin per dorm, faculty_admin per faculty). Never stored in '
  'client-editable user_metadata (CLAUDE.md §3.1). Deleted by delete_my_account (TODO-62).';

-- 2. staff_allowlist -----------------------------------------------------------------------------

create table public.staff_allowlist (
  email text primary key
    constraint staff_allowlist_email_format check (
      email = lower(btrim(email))
      and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ),
  faculty_id text not null references public.faculties (id) on delete cascade,
  role text not null default 'faculty_admin'
    constraint staff_allowlist_role check (role = 'faculty_admin'),
  created_at timestamptz not null default now()
);

comment on table public.staff_allowlist is
  'Allowlisted faculty staff addresses permitted to sign up and hold a faculty_admin role '
  '(TODO-68). Read and written only by service_role or the database owner: no client policies. '
  'Deleting a row does not delete the auth.users account, but revokes its faculty_admin role '
  'via the staff_allowlist_revoke_role trigger.';

alter table public.staff_allowlist enable row level security;
-- No policies and no client privileges: service_role and the database owner only (like dorm_admin_contacts).
revoke all on public.staff_allowlist from anon, authenticated;

-- 3. Updated before-user-created hook ------------------------------------------------------------
-- Accepts @stud.ubbcluj.ro (as in TODO-41) or an email present in staff_allowlist (case-insensitive,
-- trimmed). Never opens the whole @ubbcluj.ro domain. security definer so supabase_auth_admin can
-- check staff_allowlist despite RLS having no policies.

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if public.is_student_email(v_email) then
    return '{}'::jsonb;
  end if;

  if v_email <> '' and exists (
    select 1
    from public.staff_allowlist sa
    where sa.email = v_email
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Only @stud.ubbcluj.ro or allowlisted staff addresses can sign up.'
    )
  );
end;
$$;

revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- 4. Triggers keeping user_roles in sync with staff_allowlist ------------------------------------

create or replace function public.grant_staff_role_on_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_roles (user_id, role, faculty_id)
  select new.id, sa.role, sa.faculty_id
  from public.staff_allowlist sa
  where sa.email = lower(btrim(coalesce(new.email, '')))
  on conflict (user_id, role, dorm_id, faculty_id) do nothing;

  return new;
end;
$$;

revoke all on function public.grant_staff_role_on_signup() from public, anon, authenticated;

create trigger on_auth_user_created_staff_role
  after insert on auth.users
  for each row execute function public.grant_staff_role_on_signup();

-- If someone is added to staff_allowlist after their auth account already exists, grant the role.
create or replace function public.grant_staff_role_on_allowlist_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_roles (user_id, role, faculty_id)
  select u.id, new.role, new.faculty_id
  from auth.users u
  where lower(btrim(coalesce(u.email, ''))) = new.email
  on conflict (user_id, role, dorm_id, faculty_id) do nothing;

  return new;
end;
$$;

revoke all on function public.grant_staff_role_on_allowlist_insert() from public, anon, authenticated;

create trigger staff_allowlist_grant_role
  after insert on public.staff_allowlist
  for each row execute function public.grant_staff_role_on_allowlist_insert();

-- Deleting someone from staff_allowlist keeps their auth account but removes the granted role.
create or replace function public.revoke_staff_role_on_allowlist_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.user_roles ur
  using auth.users u
  where ur.user_id = u.id
    and lower(btrim(coalesce(u.email, ''))) = old.email
    and ur.role = old.role
    and ur.faculty_id = old.faculty_id;

  return old;
end;
$$;

revoke all on function public.revoke_staff_role_on_allowlist_delete() from public, anon, authenticated;

create trigger staff_allowlist_revoke_role
  after delete on public.staff_allowlist
  for each row execute function public.revoke_staff_role_on_allowlist_delete();

-- 5. Helper functions for RLS and the app (TODO-69, 70, 75) --------------------------------------

create or replace function public.is_faculty_admin(p_faculty_id text)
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
      and ur.role = 'faculty_admin'
      and ur.faculty_id = p_faculty_id
  );
$$;

create or replace function public.my_admin_faculties()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select ur.faculty_id
  from public.user_roles ur
  where ur.user_id = (select auth.uid())
    and ur.role = 'faculty_admin'
    and ur.faculty_id is not null
  order by ur.faculty_id;
$$;

revoke all on function public.is_faculty_admin(text) from public, anon;
revoke all on function public.my_admin_faculties() from public, anon;
grant execute on function public.is_faculty_admin(text) to authenticated;
grant execute on function public.my_admin_faculties() to authenticated;
