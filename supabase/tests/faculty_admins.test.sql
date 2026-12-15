-- TODO-68: pgTAP tests for faculty_admin roles, staff_allowlist, updated before-user-created
-- hook, role sync triggers, and helper functions (is_faculty_admin, my_admin_faculties).

begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

-- RLS is enabled on staff_allowlist --------------------------------------------------------------

select ok(
  (select relrowsecurity from pg_class where oid = 'public.staff_allowlist'::regclass),
  'RLS is enabled on staff_allowlist'
);

-- The hook: students and allowlisted staff pass; other @ubbcluj.ro and spoofs are refused --------

select is(
  public.hook_before_user_created('{"user": {"email": "ion.popescu@stud.ubbcluj.ro"}}'),
  '{}'::jsonb,
  'hook still accepts a student address'
);

select is(
  public.hook_before_user_created('{"user": {"email": "secretariat.demo@ubbcluj.ro"}}'),
  '{}'::jsonb,
  'hook accepts an allowlisted staff address'
);

select is(
  public.hook_before_user_created('{"user": {"email": "  SECRETARIAT.DEMO@UBBCLUJ.RO "}}'),
  '{}'::jsonb,
  'hook accepts an allowlisted staff address regardless of case and outer spaces'
);

select is(
  public.hook_before_user_created('{"user": {"email": "x@ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'hook refuses x@ubbcluj.ro when not on staff_allowlist'
);

select is(
  public.hook_before_user_created('{"user": {"email": "x@ubbcluj.ro.evil.com"}}') -> 'error' ->> 'http_code',
  '403',
  'hook refuses x@ubbcluj.ro.evil.com'
);

select is(
  public.hook_before_user_created('{"user": {"email": "secretariat.demo@ubbcluj.ro.evil.com"}}') -> 'error' ->> 'http_code',
  '403',
  'hook refuses spoofed domain of an allowlisted address'
);

select is(
  public.hook_before_user_created('{"user": {"email": "   "}}') -> 'error' ->> 'http_code',
  '403',
  'hook refuses blank email'
);

-- Seeded demo FMI admin has the role from the signup trigger -------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';

select is(
  public.is_faculty_admin('FMI'),
  true,
  'seeded secretariat.demo@ubbcluj.ro is faculty_admin of FMI'
);

select is(
  public.is_faculty_admin('FSEGA'),
  false,
  'FMI admin is not faculty_admin of FSEGA'
);

select is(
  public.is_faculty_admin(null),
  false,
  'is_faculty_admin(null) returns false'
);

select results_eq(
  'select * from public.my_admin_faculties()',
  array['FMI'::text],
  'my_admin_faculties() returns FMI for the demo FMI admin'
);

-- A dorm_admin is not automatically a faculty_admin.
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select is(
  public.is_faculty_admin('FMI'),
  false,
  'a dorm_admin is not a faculty_admin'
);

-- A student is not a faculty_admin and cannot read staff_allowlist or self-grant a role ----------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is(
  public.is_faculty_admin('FMI'),
  false,
  'a student is not a faculty_admin'
);

select is_empty(
  'select * from public.my_admin_faculties()',
  'my_admin_faculties() is empty for a student'
);

select throws_ok(
  'select * from public.staff_allowlist',
  '42501',
  null,
  'a student cannot read staff_allowlist'
);

select throws_ok(
  $$insert into public.staff_allowlist (email, faculty_id)
    values ('hacker@ubbcluj.ro', 'FMI')$$,
  '42501',
  null,
  'a student cannot insert into staff_allowlist'
);

select throws_ok(
  $$insert into public.user_roles (user_id, role, faculty_id)
    values ('a0000000-0000-4000-8000-000000000001', 'faculty_admin', 'FMI')$$,
  '42501',
  null,
  'a student cannot grant themselves faculty_admin'
);

select throws_ok(
  $$delete from public.staff_allowlist where email = 'secretariat.demo@ubbcluj.ro'$$,
  '42501',
  null,
  'a student cannot delete from staff_allowlist'
);

-- anon cannot call the helpers or read staff_allowlist -------------------------------------------

reset role;
set local role anon;

select throws_ok('select public.is_faculty_admin(''FMI'')', '42501', null, 'anon cannot call is_faculty_admin');
select throws_ok('select * from public.my_admin_faculties()', '42501', null, 'anon cannot call my_admin_faculties');
select throws_ok('select * from public.staff_allowlist', '42501', null, 'anon cannot read staff_allowlist');

-- Role sync triggers: signup grants role, allowlist deletion revokes role without deleting user --

reset role;

insert into public.staff_allowlist (email, faculty_id) values
  ('decanat.fsega.test@ubbcluj.ro', 'FSEGA');

insert into auth.users (id, aud, role, email) values
  ('68000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'Decanat.FSEGA.Test@UBBCluj.ro');

select results_eq(
  $$select role, faculty_id, dorm_id from public.user_roles
    where user_id = '68000000-0000-4000-8000-000000000001'$$,
  $$values ('faculty_admin'::text, 'FSEGA'::text, null::uuid)$$,
  'signup trigger grants faculty_admin with the allowlisted faculty_id (case-insensitive email)'
);

delete from public.staff_allowlist where email = 'decanat.fsega.test@ubbcluj.ro';

select is_empty(
  $$select 1 from public.user_roles
    where user_id = '68000000-0000-4000-8000-000000000001' and role = 'faculty_admin'$$,
  'removing from staff_allowlist revokes the faculty_admin role'
);

select ok(
  exists (select 1 from auth.users where id = '68000000-0000-4000-8000-000000000001'),
  'removing from staff_allowlist does not delete the auth.users account'
);

select is(
  public.hook_before_user_created('{"user": {"email": "decanat.fsega.test@ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'hook refuses an address after it is removed from staff_allowlist'
);

-- Re-adding an existing account to staff_allowlist grants the role back automatically.
insert into public.staff_allowlist (email, faculty_id) values
  ('decanat.fsega.test@ubbcluj.ro', 'FSEGA');

select results_eq(
  $$select role, faculty_id from public.user_roles
    where user_id = '68000000-0000-4000-8000-000000000001'$$,
  $$values ('faculty_admin'::text, 'FSEGA'::text)$$,
  're-adding an existing user to staff_allowlist grants faculty_admin again'
);

delete from public.staff_allowlist where email = 'decanat.fsega.test@ubbcluj.ro';

-- Constraints on user_roles and staff_allowlist --------------------------------------------------

select throws_ok(
  $$insert into public.user_roles (user_id, role)
    values ('68000000-0000-4000-8000-000000000001', 'faculty_admin')$$,
  '23514',
  null,
  'faculty_admin requires faculty_id'
);

select throws_ok(
  $$insert into public.user_roles (user_id, role, dorm_id, faculty_id)
    values ('68000000-0000-4000-8000-000000000001', 'faculty_admin',
            'd0000000-0000-4000-8000-000000000001', 'FMI')$$,
  '23514',
  null,
  'faculty_admin cannot also carry a dorm_id'
);

select throws_ok(
  $$insert into public.user_roles (user_id, role, faculty_id)
    values ('68000000-0000-4000-8000-000000000001', 'admin', 'FMI')$$,
  '23514',
  null,
  'app-wide admin cannot carry a faculty_id'
);

select throws_ok(
  $$insert into public.staff_allowlist (email, faculty_id)
    values ('UpperCase@ubbcluj.ro', 'FMI')$$,
  '23514',
  null,
  'staff_allowlist enforces lowercase trimmed emails'
);

select throws_ok(
  $$insert into public.staff_allowlist (email, faculty_id, role)
    values ('bad.role@ubbcluj.ro', 'FMI', 'admin')$$,
  '23514',
  null,
  'staff_allowlist only allows role = faculty_admin'
);

-- One user may administer two faculties without hitting user_roles_unique.
select lives_ok(
  $$insert into public.user_roles (user_id, role, faculty_id) values
    ('68000000-0000-4000-8000-000000000001', 'faculty_admin', 'FMI'),
    ('68000000-0000-4000-8000-000000000001', 'faculty_admin', 'FSEGA')$$,
  'a user can hold faculty_admin for more than one faculty'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "68000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  'select * from public.my_admin_faculties()',
  array['FMI'::text, 'FSEGA'::text],
  'my_admin_faculties() returns all administered faculties in alphabetical order'
);

select is(
  public.is_faculty_admin('FMI') and public.is_faculty_admin('FSEGA'),
  true,
  'is_faculty_admin is true for both administered faculties'
);

select * from finish();

rollback;
