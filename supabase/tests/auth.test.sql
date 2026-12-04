-- TODO-41: pgTAP tests for the @stud.ubbcluj.ro sign-up hook, the profiles trigger and the
-- RLS on profiles.

begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- The hook: accepted addresses return {} ----------------------------------------------------

select is(
  public.hook_before_user_created('{"user": {"email": "ion.popescu@stud.ubbcluj.ro"}}'),
  '{}'::jsonb,
  'accepts ion.popescu@stud.ubbcluj.ro'
);

select is(
  public.hook_before_user_created('{"user": {"email": "ION@STUD.UBBCLUJ.RO"}}'),
  '{}'::jsonb,
  'accepts ION@STUD.UBBCLUJ.RO (case does not matter)'
);

select is(
  public.hook_before_user_created('{"user": {"email": "  ana@stud.ubbcluj.ro "}}'),
  '{}'::jsonb,
  'accepts an address with surrounding spaces'
);

-- The hook: refused addresses return a 403 error ---------------------------------------------

select is(
  public.hook_before_user_created('{"user": {"email": "x@gmail.com"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses x@gmail.com'
);

select is(
  public.hook_before_user_created('{"user": {"email": "x@ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses x@ubbcluj.ro'
);

select is(
  public.hook_before_user_created('{"user": {"email": "x@stud.ubbcluj.ro.evil.com"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses x@stud.ubbcluj.ro.evil.com'
);

select is(
  public.hook_before_user_created('{"user": {"email": "x@evilstud.ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses x@evilstud.ubbcluj.ro'
);

select is(
  public.hook_before_user_created('{"user": {"email": "a@b@stud.ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses an address with two @'
);

select is(
  public.hook_before_user_created('{"user": {"email": "@stud.ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses an address with nothing before @'
);

select is(
  public.hook_before_user_created('{"user": {"email": "ion popescu@stud.ubbcluj.ro"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses an address with a space inside'
);

select is(
  public.hook_before_user_created('{"user": {"phone": "40700000000"}}') -> 'error' ->> 'http_code',
  '403',
  'refuses a sign-up without an email'
);

-- Only Supabase Auth may call the hook ------------------------------------------------------

select ok(
  not has_function_privilege('anon', 'public.hook_before_user_created(jsonb)', 'execute'),
  'anon cannot call the hook'
);

select ok(
  not has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'execute'),
  'authenticated cannot call the hook'
);

select ok(
  has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'execute'),
  'supabase_auth_admin can call the hook'
);

-- The trigger creates the profile ------------------------------------------------------------

insert into auth.users (id, aud, role, email) values
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'ion.test41@stud.ubbcluj.ro'),
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'ana.test41@stud.ubbcluj.ro');

select results_eq(
  $$select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'$$,
  array['ion.test41'],
  'the trigger creates a profile with the part of the email before @'
);

select results_eq(
  $$select count(*)::int from public.profiles
    where id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')$$,
  array[2],
  'every new user gets a profile'
);

-- RLS: each user reads and changes only their own row ----------------------------------------

set local role anon;

select is_empty(
  'select * from public.profiles',
  'anon cannot read profiles'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select results_eq(
  'select id from public.profiles',
  $$values ('11111111-1111-1111-1111-111111111111'::uuid)$$,
  'a user reads only their own profile, not someone else''s'
);

update public.profiles set display_name = 'Ion' where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set display_name = 'hacked' where id = '22222222-2222-2222-2222-222222222222';

select results_eq(
  $$select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'$$,
  array['Ion'],
  'a user can change their own display_name'
);

select throws_ok(
  $$update public.profiles set display_name = '' where id = '11111111-1111-1111-1111-111111111111'$$,
  '23514',
  null,
  'an empty display_name is rejected'
);

select throws_ok(
  $$update public.profiles set display_name = repeat('a', 61) where id = '11111111-1111-1111-1111-111111111111'$$,
  '23514',
  null,
  'a display_name longer than 60 characters is rejected'
);

select throws_ok(
  $$update public.profiles set created_at = now() - interval '1 year'
    where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501',
  null,
  'a user cannot change columns other than display_name'
);

select throws_ok(
  $$insert into public.profiles (id, display_name) values ('33333333-3333-3333-3333-333333333333', 'x')$$,
  '42501',
  null,
  'a user cannot insert profiles directly'
);

set local role postgres;

select results_eq(
  $$select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'$$,
  array['ana.test41'],
  'a user cannot change someone else''s profile'
);

select * from finish();

rollback;
