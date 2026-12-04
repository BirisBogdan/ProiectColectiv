-- TODO-50: pgTAP tests for loan_requests and its functions. Uses seed.sql: demo.rezident1/2
-- (a...01/02) in room 101 (floor 1), demo.admin (a...03) in room 204 (floor 2), demo.coleg1
-- (a...05) in room 202 (floor 2), and the demo requests "Fier de călcat" (demo.rezident2) and
-- "Tigaie" (demo.admin).

begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

insert into auth.users (id, aud, role, email) values
  ('c5000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'strain.50@stud.ubbcluj.ro');

-- An expired one (older than 3 days), which must not show anywhere.
insert into public.loan_requests (dorm_id, floor, requester_id, item, created_at) values
  ('d0000000-0000-4000-8000-000000000001', 1, 'a0000000-0000-4000-8000-000000000002', 'Uscător vechi', now() - interval '3 days 1 minute');

create temporary table iron on commit drop as
select id from public.loan_requests where item = 'Fier de călcat';
grant select on iron to authenticated, anon;

-- Schema --------------------------------------------------------------------------------------

select has_table('public', 'loan_requests', 'loan_requests exists');
select results_eq(
  $$select relrowsecurity from pg_class where oid = 'public.loan_requests'::regclass$$,
  array[true],
  'RLS is enabled on loan_requests'
);
select is(public.loan_request_lifetime(), interval '3 days', 'an open request lasts 3 days');

-- The board -------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  'select item, requester_name, is_mine from public.dorm_loan_board()',
  $$values ('Fier de călcat'::text, 'demo.rezident2'::text, false), ('Tigaie', 'demo.admin', false)$$,
  'floor 1 sees its own floor''s request first; the expired one is hidden'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';

select results_eq(
  'select item from public.dorm_loan_board()',
  $$values ('Tigaie'::text), ('Fier de călcat')$$,
  'floor 2 sees floor 2 first'
);
select ok(
  pg_get_function_result('public.dorm_loan_board()'::regprocedure) not like '%requester_id%',
  'the board has no requester_id, only the display name'
);
select is_empty(
  $$select 1 from public.loan_requests where item = 'Uscător vechi'$$,
  'an expired request is not readable by the dorm either'
);

-- Asking ---------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

create temporary table pan on commit drop as
select public.ask_to_borrow('  Tigaie mică ', 'Pentru omletă', now() + interval '1 day') as id;

select results_eq(
  'select item, floor, status from public.loan_requests where id = (select id from pan)',
  $$values ('Tigaie mică'::text, 1, 'open'::text)$$,
  'a request is open, trimmed, with the requester''s floor'
);
select throws_ok($$select public.ask_to_borrow('X')$$, 'P0001', 'invalid', 'an item of 1 character: invalid');
select throws_ok(
  $$select public.ask_to_borrow('Cort', null, now() - interval '1 hour')$$,
  'P0001', 'invalid', 'needed until a moment in the past: invalid'
);
select lives_ok($$select public.ask_to_borrow('Uscător de păr')$$, 'a second open request');
select lives_ok($$select public.ask_to_borrow('Prelungitor')$$, 'a third open request');
select throws_ok(
  $$select public.ask_to_borrow('Al patrulea lucru')$$,
  'P0001', 'too_many_requests', 'a fourth open request: too_many_requests'
);
select throws_ok(
  $$insert into public.loan_requests (dorm_id, requester_id, item)
    values ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Direct')$$,
  '42501', null, 'nobody writes loan_requests directly'
);
select throws_ok(
  format('select public.offer_to_lend(%L)', (select id from pan)),
  'P0001', 'own_request', 'you cannot lend to yourself'
);

-- Two people offer: the first one wins -------------------------------------------------------------

select lives_ok('select public.offer_to_lend((select id from iron))', 'demo.rezident1 offers the iron first');

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';

select throws_ok(
  'select public.offer_to_lend((select id from iron))',
  'P0001', 'already_taken', 'demo.coleg1 offers a moment later: already_taken'
);
select is_empty(
  'select 1 from public.loan_requests where id = (select id from iron)',
  'once accepted, the request is no longer visible to the rest of the dorm'
);
select is_empty(
  'select 1 from public.dorm_loan_board() where id = (select id from iron)',
  'nor on the board'
);

-- The handover: each side sees the other's room -------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select results_eq(
  'select status, role, other_name, other_room_number from public.my_loans() where id = (select id from iron)',
  $$values ('accepted'::text, 'borrower'::text, 'demo.rezident1'::text, '101'::text)$$,
  'the borrower sees who lends and their room number'
);
select ok(
  pg_get_function_result('public.my_loans()'::regprocedure) not like '%email%'
    and pg_get_function_result('public.my_loans()'::regprocedure) !~ '(requester_id|lender_id|user_id)',
  'my_loans returns no email and no user id'
);
select throws_ok(
  'select public.mark_returned((select id from iron))',
  'P0001', 'not_allowed', 'the borrower cannot mark it returned'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select results_eq(
  'select role, other_name, other_room_number from public.my_loans() where id = (select id from iron)',
  $$values ('lender'::text, 'demo.rezident2'::text, '101'::text)$$,
  'the lender sees who borrows and their room number'
);
select lives_ok('select public.mark_returned((select id from iron))', 'the lender marks it returned');
select throws_ok(
  'select public.mark_returned((select id from iron))',
  'P0001', 'not_accepted', 'marking it returned twice: not_accepted'
);
select results_eq(
  'select status from public.my_loans() where id = (select id from iron)',
  array['returned'],
  'it shows as returned'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';

select throws_ok(
  'select public.mark_returned((select id from iron))',
  'P0001', 'not_found', 'a third person cannot touch it'
);

-- Cancelling and expiry -------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select throws_ok(
  format('select public.cancel_loan_request(%L)', (select id from pan)),
  'P0001', 'not_found', 'only the requester can cancel'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok(format('select public.cancel_loan_request(%L)', (select id from pan)), 'the requester cancels');
select throws_ok(
  format('select public.cancel_loan_request(%L)', (select id from pan)),
  'P0001', 'not_open', 'cancelling twice: not_open'
);

set local request.jwt.claims = '{"sub": "a0000000-0000-4000-8000-000000000005", "role": "authenticated"}';

select throws_ok(
  $$select public.offer_to_lend((select id from public.loan_requests where item = 'Uscător vechi'))$$,
  'P0001', 'not_found', 'an expired request cannot be found by the dorm'
);

-- Strangers and anon -----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "c5000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok('select * from public.dorm_loan_board()', 'P0001', 'not_member', 'a stranger cannot see the board');
select is_empty('select * from public.loan_requests', 'a stranger reads no requests');

set local role anon;
set local request.jwt.claims = '{}';

select throws_ok('select * from public.loan_requests', '42501', null, 'anon cannot read requests');

select * from finish();

rollback;
