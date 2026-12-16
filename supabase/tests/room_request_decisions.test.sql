-- TODO-70: pgTAP tests for the faculty admin's decisions: approve_room_request,
-- reject_room_request, cancel_approved_room_request and admin_room_requests.
-- Two admins approving at the same moment cannot be tested in one session; the exclusion
-- constraint behind it is covered here and in room_requests.test.sql.

begin;

create extension if not exists pgtap with schema extensions;

select plan(47);

-- Only these requests, and a known timetable: one teaching period around today, no classes
-- except the one added below.
delete from public.room_requests;
delete from public.room_schedule;
delete from public.teaching_periods;
insert into public.teaching_periods (start_date, end_date) values (
  (now() at time zone 'Europe/Bucharest')::date - 7,
  (now() at time zone 'Europe/Bucharest')::date + 20
);

insert into auth.users (id, aud, role, email) values
  ('70000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'student1.t70@stud.ubbcluj.ro'),
  ('70000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'student2.t70@stud.ubbcluj.ro'),
  ('70000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'fmi.admin.t70@ubbcluj.ro'),
  ('70000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'fsega.admin.t70@ubbcluj.ro');

insert into public.user_roles (user_id, role, faculty_id) values
  ('70000000-0000-4000-8000-000000000003', 'faculty_admin', 'FMI'),
  ('70000000-0000-4000-8000-000000000004', 'faculty_admin', 'FSEGA');

insert into public.buildings (id, name, faculty, address)
values ('t70-fsega', 'Clădire de test FSEGA', 'FSEGA', 'Adresa de test');
insert into public.rooms (id, building_id, code, floor, capacity)
values ('t70-room', 't70-fsega', 'T70', 1, 30);

-- n hours after midnight (Bucharest), p_days from today.
create function pg_temp.at(p_days integer, p_time time) returns timestamptz language sql as $$
  select ((now() at time zone 'Europe/Bucharest')::date + p_days + p_time) at time zone 'Europe/Bucharest';
$$;

create function pg_temp.rid(p_n integer) returns uuid language sql as $$
  select ('70000000-0000-4000-8000-0000000001' || lpad(p_n::text, 2, '0'))::uuid;
$$;

insert into public.room_requests
  (id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason, status, student_seen_at)
select pg_temp.rid(v.n), v.room_id, v.faculty_id,
  ('70000000-0000-4000-8000-00000000000' || v.student)::uuid,
  pg_temp.at(v.days, v.start_at), pg_temp.at(v.days, v.end_at), 10,
  'Cerere de test pentru deciziile adminului.', v.status, now()
from (values
  -- 1 is approved; 2 and 3 overlap it; 4 starts when it ends; 5 is another room; 6 another day.
  (1, 'c-510', 'FMI', 1, 3, time '16:00', time '18:00', 'pending'),
  (2, 'c-510', 'FMI', 2, 3, time '17:00', time '19:00', 'pending'),
  (3, 'c-510', 'FMI', 2, 3, time '15:00', time '17:00', 'pending'),
  (4, 'c-510', 'FMI', 2, 3, time '18:00', time '20:00', 'pending'),
  (5, 'c-512', 'FMI', 2, 3, time '16:00', time '18:00', 'pending'),
  (6, 'c-510', 'FMI', 2, 4, time '16:00', time '18:00', 'pending'),
  (7, 't70-room', 'FSEGA', 1, 3, time '16:00', time '18:00', 'pending'),
  (8, 'c-510', 'FMI', 1, -2, time '16:00', time '18:00', 'pending'),   -- expired
  (9, 'c-510', 'FMI', 1, 5, time '10:00', time '12:00', 'pending'),    -- a class appears on it
  (10, 'gamma', 'FMI', 1, 25, time '10:00', time '12:00', 'pending')   -- outside the periods
) as v (n, room_id, faculty_id, student, days, start_at, end_at, status);

insert into public.room_schedule (room_id, day, start_time, end_time, subject, group_name)
values ('c-510', extract(isodow from (now() at time zone 'Europe/Bucharest')::date + 5)::smallint,
  '11:00', '13:00', 'Baze de date', 'Seminar 211');

-- 1. Who may call them ---------------------------------------------------------------------------

set local role anon;
select throws_ok($$select public.approve_room_request(pg_temp.rid(1))$$, '42501', null,
  'anon cannot call approve_room_request');
select throws_ok($$select public.reject_room_request(pg_temp.rid(1), 'Nu se poate.')$$, '42501', null,
  'anon cannot call reject_room_request');
select throws_ok($$select public.cancel_approved_room_request(pg_temp.rid(1), 'Nu se poate.')$$, '42501', null,
  'anon cannot call cancel_approved_room_request');
select throws_ok($$select * from public.admin_room_requests()$$, '42501', null,
  'anon cannot call admin_room_requests');

set local role authenticated;
select throws_ok($$select public.approve_room_request(pg_temp.rid(1))$$, 'P0001', 'not_signed_in',
  'a session without a user is refused');

set local request.jwt.claims = '{"sub": "70000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok($$select public.approve_room_request(pg_temp.rid(1))$$, 'P0001', 'not_faculty_admin',
  'a student cannot approve, not even their own request');
select throws_ok($$select public.reject_room_request(pg_temp.rid(2), 'Vreau eu sala.')$$, 'P0001', 'not_faculty_admin',
  'a student cannot reject');
select throws_ok($$select public.cancel_approved_room_request(pg_temp.rid(1), 'Vreau eu sala.')$$, 'P0001', 'not_faculty_admin',
  'a student cannot take back an approval');
select throws_ok($$select * from public.admin_room_requests()$$, 'P0001', 'not_faculty_admin',
  'a student cannot list the requests');
select throws_ok($$select public.approve_room_request(gen_random_uuid())$$, 'P0001', 'not_faculty_admin',
  'a student gets the same refusal for an id that does not exist');
select throws_ok($$select public.lock_room_request_for_decision(pg_temp.rid(1))$$, '42501', null,
  'the internal helper cannot be called by clients');

-- 2. The list ------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "70000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select results_eq(
  $$select id from public.admin_room_requests()$$,
  $$select pg_temp.rid(n) from unnest(array[3, 1, 5, 2, 4, 6, 9, 10, 8]) with ordinality as o (n, i) order by i$$,
  'the FMI admin sees the FMI requests only: pending by start, then the expired one'
);
select results_eq(
  $$select student_name, room_code, building_id, capacity, effective_status, overlapping_pending, schedule_unknown
    from public.admin_room_requests() where id = pg_temp.rid(1)$$,
  $$select 'student1.t70'::text, 'C510'::text, r.building_id, r.capacity, 'pending'::text, 2, false
    from public.rooms r where r.id = 'c-510'$$,
  'a row has the display name, the room and the two overlapping pending requests'
);
select ok(
  not exists (select 1 from public.admin_room_requests() a where to_jsonb(a)::text like '%@%'),
  'no email anywhere in the list'
);
select results_eq(
  $$select id from public.admin_room_requests() where schedule_unknown$$,
  $$select pg_temp.rid(10)$$,
  'schedule_unknown only outside the teaching periods'
);
select results_eq(
  $$select id, status from public.admin_room_requests('expired')$$,
  $$values (pg_temp.rid(8), 'pending'::text)$$,
  'the filter knows the computed expired status'
);
select results_eq(
  $$select id from public.admin_room_requests('pending', pg_temp.at(4, '16:00'), pg_temp.at(5, '10:00'))$$,
  $$select pg_temp.rid(6)$$,
  'p_from is inclusive, p_to is exclusive'
);

-- 3. Approve -------------------------------------------------------------------------------------

select throws_ok($$select public.approve_room_request(gen_random_uuid())$$, 'P0001', 'not_found',
  'an unknown id is not_found for an admin');
select throws_ok($$select public.approve_room_request(pg_temp.rid(7))$$, 'P0001', 'not_faculty_admin',
  'the FMI admin cannot approve a FSEGA room');
select throws_ok($$select public.approve_room_request(pg_temp.rid(8))$$, 'P0001', 'started',
  'an expired request cannot be approved');
select throws_ok($$select public.approve_room_request(pg_temp.rid(9))$$, 'P0001', 'room_has_class',
  'a class that appeared in the timetable since then blocks the approval');
select throws_ok($$select public.cancel_approved_room_request(pg_temp.rid(1), 'Nu e aprobată.')$$, 'P0001', 'not_approved',
  'a pending request cannot be cancelled by the admin');

select is(public.approve_room_request(pg_temp.rid(1), '  Cheia e la portar. '), 2,
  'approving returns the number of requests rejected automatically');

reset role;
select results_eq(
  $$select status, decision_note, decided_by, decided_at is not null, student_seen_at is null
    from public.room_requests where id = pg_temp.rid(1)$$,
  $$values ('approved'::text, 'Cheia e la portar.'::text, '70000000-0000-4000-8000-000000000003'::uuid, true, true)$$,
  'the approved request has the note, who decided and when, and is unseen again'
);
select results_eq(
  $$select id, decision_note, decided_by, decided_at is not null, student_seen_at is null
    from public.room_requests where status = 'rejected' order by id$$,
  $$select pg_temp.rid(n), 'Sala a fost aprobată pentru o altă cerere în acest interval.'::text,
      '70000000-0000-4000-8000-000000000003'::uuid, true, true
    from unnest(array[2, 3]) as n$$,
  'exactly the two overlapping requests are rejected, with the automatic note'
);
select results_eq(
  $$select id from public.room_requests where status = 'pending' order by id$$,
  $$select pg_temp.rid(n) from unnest(array[4, 5, 6, 7, 8, 9, 10]) as n$$,
  'back-to-back, other room, other day and expired requests are left alone'
);

-- A second request on the approved interval (sent in a race): pending, but not approvable.
insert into public.room_requests
  (id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason)
values (pg_temp.rid(11), 'c-510', 'FMI', '70000000-0000-4000-8000-000000000002',
  pg_temp.at(3, '16:30'), pg_temp.at(3, '17:30'), 10, 'Cerere trimisă chiar în timpul aprobării.');

set local role authenticated;
select throws_ok($$select public.approve_room_request(pg_temp.rid(11))$$, 'P0001', 'room_taken',
  'a second approval on the same interval is refused');
select throws_ok($$select public.approve_room_request(pg_temp.rid(1))$$, 'P0001', 'not_pending',
  'approving twice is refused');
select throws_ok($$select public.reject_room_request(pg_temp.rid(1), 'M-am răzgândit.')$$, 'P0001', 'not_pending',
  'approved -> rejected is refused');
select throws_ok($$select public.approve_room_request(pg_temp.rid(2))$$, 'P0001', 'not_pending',
  'rejected -> approved is refused');
select is(public.approve_room_request(pg_temp.rid(4), '   '), 0,
  'the request right after the approved one can be approved too');
select is((select decision_note from public.admin_room_requests() where id = pg_temp.rid(4)), null,
  'a blank note on an approval is stored as null');
select throws_ok(
  $$update public.room_requests set status = 'pending' where id = pg_temp.rid(1)$$, '42501', null,
  'approved -> pending: an admin cannot write the table directly');

-- 4. The student sees the answer -----------------------------------------------------------------

set local request.jwt.claims = '{"sub": "70000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select results_eq(
  $$select effective_status, decision_note, student_seen_at is null from public.my_room_requests()
    where id = pg_temp.rid(1)$$,
  $$values ('approved'::text, 'Cheia e la portar.'::text, true)$$,
  'the student reads approved, with the note'
);

-- 5. Reject --------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "70000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok($$select public.reject_room_request(pg_temp.rid(5), null)$$, 'P0001', 'note_required',
  'rejecting without a note is refused');
select throws_ok($$select public.reject_room_request(pg_temp.rid(5), '  nu   ')$$, 'P0001', 'note_required',
  'spaces do not count towards the 5 characters');
select throws_ok($$select public.reject_room_request(pg_temp.rid(7), 'Sala e ocupată.')$$, 'P0001', 'not_faculty_admin',
  'the FMI admin cannot reject a FSEGA request');
select throws_ok($$select public.reject_room_request(pg_temp.rid(8), 'Prea târziu.')$$, 'P0001', 'started',
  'an expired request cannot be rejected');
select lives_ok($$select public.reject_room_request(pg_temp.rid(5), 'Sala e în renovare.')$$,
  'a pending request is rejected with a note');
select results_eq(
  $$select effective_status, decision_note from public.admin_room_requests() where id = pg_temp.rid(5)$$,
  $$values ('rejected'::text, 'Sala e în renovare.'::text)$$,
  'the rejected request keeps the note'
);

-- 6. Take back an approval -----------------------------------------------------------------------

select throws_ok($$select public.cancel_approved_room_request(pg_temp.rid(1), null)$$, 'P0001', 'note_required',
  'taking back an approval needs a note');
select throws_ok($$select public.cancel_approved_room_request(pg_temp.rid(5), 'Altă ședință.')$$, 'P0001', 'not_approved',
  'a rejected request cannot be cancelled');
select lives_ok($$select public.cancel_approved_room_request(pg_temp.rid(1), 'Sala e luată de o ședință.')$$,
  'an approved request is cancelled with a note');
select results_eq(
  $$select effective_status, decision_note from public.admin_room_requests() where id = pg_temp.rid(1)$$,
  $$values ('cancelled'::text, 'Sala e luată de o ședință.'::text)$$,
  'the cancelled request keeps the new note'
);
select is(public.approve_room_request(pg_temp.rid(11)), 0,
  'the interval is free again: the other request can be approved');

-- 7. Another faculty -----------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "70000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select results_eq(
  $$select id from public.admin_room_requests()$$,
  $$select pg_temp.rid(7)$$,
  'the FSEGA admin sees only the FSEGA request'
);
select is(public.approve_room_request(pg_temp.rid(7)), 0, 'and approves it');

select * from finish();

rollback;
