-- TODO-41: sign-in only for @stud.ubbcluj.ro, and a profile for every user.

-- 1. The before-user-created auth hook (CLAUDE.md §3.1) -------------------------------------
-- This is the rule; the check in the login form (TODO-51) is only for UX. It runs for every
-- sign-up through Supabase Auth (email OTP, magic link, password, OAuth), so changing the form
-- without this function never lets anyone in. Configured in supabase/config.toml,
-- [auth.hook.before_user_created].

-- True only for a single "@", a non-empty local part without spaces, and a domain that is
-- exactly stud.ubbcluj.ro, whatever the case. x@stud.ubbcluj.ro.evil.com and x@ubbcluj.ro
-- are refused. Same rule as isStudentEmail in apps/web/features/dorm/lib/auth.ts.
create or replace function public.is_student_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(btrim(p_email)) ~ '^[^@[:space:]]+@stud\.ubbcluj\.ro$', false);
$$;

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if public.is_student_email(event -> 'user' ->> 'email') then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Only @stud.ubbcluj.ro addresses can sign up.'
    )
  );
end;
$$;

-- Only Supabase Auth calls the hook.
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant execute on function public.is_student_email(text) to supabase_auth_admin;

-- 2. profiles --------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    constraint profiles_display_name_length check (char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per user, created by on_auth_user_created. Deleted with the auth user (on delete '
  'cascade). Roommates see each other only through the functions of TODO-42, never by select.';

alter table public.profiles enable row level security;

-- Everyone reads and changes only their own row.
create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Rows are created only by the trigger and removed only with the auth user. Of the columns,
-- a user may change only display_name.
revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;

-- The profile of a new user, with display_name from the part of the email before "@"
-- (ion.popescu@stud.ubbcluj.ro -> ion.popescu). If you add a required column to profiles,
-- fill it here too, or sign-up breaks (CLAUDE.md §3.1).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(left(split_part(coalesce(new.email, ''), '@', 1), 60), ''), 'student')
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
