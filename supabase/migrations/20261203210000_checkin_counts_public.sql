-- TODO-34: the app reads the check-in counts with the anon key, like the rooms (TODO-31).
--
-- room_checkin_counts was readable by authenticated only, because granting it to anon "would
-- leak the room catalog that rooms' RLS hides from anon" (TODO-33). Since TODO-31 the catalog is
-- public (migration rooms_public_read), so that reason is gone. The view still shows counts
-- only (room_id, active_count), never user_id: nobody sees who is in a room.
-- room_checkins itself stays closed: no select for anon, writes only through checkin_room and
-- checkout.

grant select on public.room_checkin_counts to anon;

comment on view public.room_checkin_counts is
  'Active check-ins per room (every room has a row, 0 when empty). Counts only, never user_id. '
  'Readable by anon and authenticated: the room catalog is public (TODO-31, TODO-34).';
