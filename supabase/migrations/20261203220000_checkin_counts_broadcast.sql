-- TODO-35: live check-in counts for everyone, over Supabase Realtime.
--
-- Why a broadcast and not postgres_changes on room_checkins: Realtime applies RLS to
-- postgres_changes, and room_checkins is closed to anon (and holds user_id, which must never
-- reach another browser). So the database itself sends, on every check-in and check-out,
-- the new count of that room on the public broadcast topic 'room-checkins', event 'count':
--
--   { "room_id": "c-512", "active_count": 3 }
--
-- Only room_id and the count, never user_id: the same thing room_checkin_counts shows anon
-- (migration checkin_counts_public). The total is sent, not +1/-1, so a lost or duplicated
-- message cannot leave a wrong number on screen.
--
-- Expiry (2 hours, checkin_room) is not an event: nothing changes in the table when a check-in
-- expires. The app's 60-second refresh of the list catches those (RoomList.tsx).

create or replace function public.broadcast_room_checkin_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  -- Same rule as room_checkin_counts: not ended, and expiry is exclusive.
  select count(*)::int
  into v_count
  from public.room_checkins c
  where c.room_id = new.room_id
    and c.ended_at is null
    and c.expires_at > now();

  -- private = false: a public topic, so the browser can listen with the anon key and no
  -- realtime.messages policy. realtime.send never raises: a Realtime problem only logs a
  -- warning and the check-in itself still succeeds.
  perform realtime.send(
    jsonb_build_object('room_id', new.room_id, 'active_count', v_count),
    'count',
    'room-checkins',
    false
  );
  return null;
end;
$$;

revoke all on function public.broadcast_room_checkin_count() from public, anon, authenticated;

comment on function public.broadcast_room_checkin_count() is
  'Sends the active check-in count of a room on the Realtime topic room-checkins (event count). '
  'Payload: room_id and active_count only, never user_id (TODO-35).';

-- Insert = check-in; an update of ended_at = check-out, or the previous check-in that a
-- signed-in person's new check-in ends (checkin_room).
create trigger room_checkins_broadcast_count
  after insert or update of ended_at on public.room_checkins
  for each row
  execute function public.broadcast_room_checkin_count();
