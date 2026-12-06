-- TODO-47: pgTAP tests for dorm_admin_contacts and the email columns of maintenance_reports.

begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

select has_table('public', 'dorm_admin_contacts', 'dorm_admin_contacts exists');

select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.dorm_admin_contacts'::regclass$$,
  array[true],
  'RLS is enabled on dorm_admin_contacts'
);

select has_column('public', 'maintenance_reports', 'emailed_at', 'maintenance_reports has emailed_at');
select has_column('public', 'maintenance_reports', 'email_error', 'maintenance_reports has email_error');

select results_eq(
  $$select count(*)::int from public.dorm_admin_contacts where dorm_id = 'd0000000-0000-4000-8000-000000000001'$$,
  array[1],
  'the demo dorm has a contact'
);

select throws_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email) values ('d0000000-0000-4000-8000-000000000001', 'altul@example.test')$$,
  '23505',
  null,
  'a dorm has only one contact'
);

select throws_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email) values ('nu-este-uuid', 'a@example.test')$$,
  '22P02',
  null,
  'the dorm id must be a uuid'
);

delete from public.dorm_admin_contacts;

select throws_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email) values ('d0000000-0000-4000-8000-000000000001', 'fara-arond')$$,
  '23514',
  null,
  'an email without @ is rejected'
);

select throws_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email) values ('d0000000-0000-4000-8000-000000000001', 'a b@example.test')$$,
  '23514',
  null,
  'an email with a space is rejected'
);

select throws_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email, name) values ('d0000000-0000-4000-8000-000000000001', 'a@example.test', '')$$,
  '23514',
  null,
  'an empty name is rejected'
);

select lives_ok(
  $$insert into public.dorm_admin_contacts (dorm_id, email, name) values ('d0000000-0000-4000-8000-000000000001', 'admin@example.test', 'Admin')$$,
  'a valid contact is accepted'
);

set local role anon;

select throws_ok(
  'select * from public.dorm_admin_contacts',
  '42501',
  null,
  'anon cannot read the contacts'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select throws_ok(
  'select * from public.dorm_admin_contacts',
  '42501',
  null,
  'not even the dorm_admin can read the contacts from the app'
);

select throws_ok(
  $$update public.dorm_admin_contacts set email = 'x@example.test'$$,
  '42501',
  null,
  'a signed-in user cannot change the contacts'
);

select throws_ok(
  $$update public.maintenance_reports set emailed_at = now()$$,
  '42501',
  null,
  'a signed-in user cannot write emailed_at'
);

set local role service_role;

select results_eq(
  $$select email from public.dorm_admin_contacts$$,
  $$values ('admin@example.test'::text)$$,
  'service_role (the Edge Function) can read the contacts'
);

select lives_ok(
  $$update public.maintenance_reports set emailed_at = now(), email_error = null$$,
  'service_role can write emailed_at and email_error'
);

select * from finish();

rollback;
