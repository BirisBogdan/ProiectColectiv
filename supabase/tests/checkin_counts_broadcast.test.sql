-- TODO-35: every check-in and check-out sends the room's new count on the public Realtime
-- topic 'room-checkins', with room_id and active_count only. Uses the demo seed.
--
-- Every row of one transaction has the same now(), so the messages cannot be ordered by time:
-- the test empties the topic before each step instead (all of it is rolled back at the end).

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

delete from realtime.messages where topic = 'room-checkins';

set local role anon;
create temporary table made on commit drop as
select * from public.checkin_room('c-512');
reset role;

select results_eq(
  $$select topic, event, private, payload ->> 'room_id', (payload ->> 'active_count')::int
    from realtime.messages where topic = 'room-checkins'$$,
  $$values ('room-checkins'::text, 'count'::text, false, 'c-512'::text, 1)$$,
  'a check-in sends one message: count 1 for c-512, on the public topic room-checkins'
);

select is(
  (select array_agg(key order by key)
   from realtime.messages m, jsonb_object_keys(m.payload) as key
   -- Newer Supabase images add the message's own id to the payload inside realtime.send
   -- (TODO-59 found it); it is not ours and says nothing about the user, so it is left out.
   where m.topic = 'room-checkins' and key <> 'id'),
  array['active_count', 'room_id'],
  'the payload holds room_id and active_count only (no user_id)'
);

delete from realtime.messages where topic = 'room-checkins';
set local role anon;
do $$ begin perform public.checkin_room('c-512'); end $$;
reset role;

select results_eq(
  $$select (payload ->> 'active_count')::int from realtime.messages where topic = 'room-checkins'$$,
  array[2],
  'a second check-in sends the total (2), not +1'
);

delete from realtime.messages where topic = 'room-checkins';
set local role anon;
do $$ begin perform public.checkout((select id from made)); end $$;
reset role;

select results_eq(
  $$select payload ->> 'room_id', (payload ->> 'active_count')::int
    from realtime.messages where topic = 'room-checkins'$$,
  $$values ('c-512'::text, 1)$$,
  'a check-out sends the lower count'
);

delete from realtime.messages where topic = 'room-checkins';
set local role anon;
do $$ begin perform public.checkout((select id from made)); end $$;
reset role;

select is_empty(
  $$select * from realtime.messages where topic = 'room-checkins'$$,
  'a check-out that changes nothing (already ended) sends nothing'
);

select ok(
  not has_function_privilege('anon', 'public.broadcast_room_checkin_count()', 'execute'),
  'anon cannot call the trigger function'
);

select ok(
  not has_function_privilege('authenticated', 'public.broadcast_room_checkin_count()', 'execute'),
  'authenticated cannot call the trigger function'
);

select * from finish();

rollback;
