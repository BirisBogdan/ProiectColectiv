-- TODO-72: pgTAP tests for faculty_admin_contacts and room_requests.notified_status.

begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

select has_table('public', 'faculty_admin_contacts', 'faculty_admin_contacts exists');
select has_column('public', 'room_requests', 'notified_status', 'room_requests has notified_status');

-- The demo faculty has a test address (seed.sql; ".test" cannot receive real email).
select results_eq(
  $$select email from public.faculty_admin_contacts where faculty_id = 'FMI'$$,
  $$values ('secretariat.fmi@example.test')$$,
  'the seed gives FMI a test address'
);

-- Constraints ------------------------------------------------------------------------------------
select throws_ok(
  $$insert into public.faculty_admin_contacts (faculty_id, email) values ('FSEGA', 'not-an-email')$$,
  '23514',
  null,
  'an address without @ is refused'
);

select throws_ok(
  $$update public.room_requests set notified_status = 'expired'
    where id = 'f0000000-0000-4000-8000-000000000001'$$,
  '23514',
  null,
  'notified_status accepts only the four stored statuses'
);

select lives_ok(
  $$update public.room_requests set notified_status = 'pending'
    where id = 'f0000000-0000-4000-8000-000000000001'$$,
  'notified_status can be set to a stored status'
);

select results_eq(
  $$select count(*)::integer from public.room_requests where notified_status is not null$$,
  $$values (1)$$,
  'the demo rows start with notified_status null'
);

-- No client can read or write the contacts ------------------------------------------------------
set local role anon;
select throws_ok(
  'select * from public.faculty_admin_contacts', '42501', null, 'anon cannot read faculty_admin_contacts'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  'select * from public.faculty_admin_contacts', '42501', null, 'a student cannot read faculty_admin_contacts'
);

-- The faculty admin of FMI is no exception: the address is read only by the Edge Function.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000009", "role": "authenticated"}';
select throws_ok(
  'select * from public.faculty_admin_contacts', '42501', null, 'a faculty admin cannot read faculty_admin_contacts'
);

select throws_ok(
  $$insert into public.faculty_admin_contacts (faculty_id, email) values ('FSEGA', 'x@example.test')$$,
  '42501',
  null,
  'a client cannot write faculty_admin_contacts'
);

-- The local webhook (seed.sql, local only) ------------------------------------------------------
reset role;
select ok(
  not exists (select 1 from pg_extension where extname = 'pg_net')
    or exists (
      select 1 from pg_trigger
      where tgname = 'room_request_email_webhook' and tgrelid = 'public.room_requests'::regclass
    ),
  'with pg_net on, the local room request email webhook exists'
);

select * from finish();
rollback;
