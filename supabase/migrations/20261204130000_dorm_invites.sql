-- TODO-43 (backlog #41): invite codes, the only way into a dorm room (CLAUDE.md §3.8).
--
-- Who creates codes (the open question of backlog #41): the dorm_admin for any room of their
-- dorm, and an active member only for their own room. So the first person in a room gets a code
-- from the administrator, and roommates pass codes to each other. If the team decides
-- otherwise, only create_dorm_invite changes.
--
-- Errors are raised with errcode P0001 and the error key as the message ('invalid_code',
-- 'room_full', ...); features/dorm/queries/invites.ts turns them into typed results.

create extension if not exists pgcrypto with schema extensions;

create table public.dorm_invites (
  id uuid primary key default gen_random_uuid(),
  dorm_room_id uuid not null references public.dorm_rooms (id) on delete cascade,
  -- Generated codes are 8 characters without 0/O/1/I/L; the demo code DEMO2026 is not.
  code text not null unique
    constraint dorm_invites_code_format check (code ~ '^[A-Z0-9]{4,16}$'),
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  max_uses integer not null
    constraint dorm_invites_max_uses check (max_uses between 1 and 6),
  uses integer not null default 0
    constraint dorm_invites_uses check (uses between 0 and max_uses),
  revoked_at timestamptz null,
  created_at timestamptz not null default now()
);

comment on table public.dorm_invites is
  'Invite codes into a dorm room (TODO-43). Written only by create_dorm_invite, '
  'redeem_dorm_invite and revoke_dorm_invite. Holds user data (created_by): add it to the '
  'account deletion function when that exists (CLAUDE.md §3.10).';

create index dorm_invites_room_idx on public.dorm_invites (dorm_room_id);
create index dorm_invites_created_by_idx on public.dorm_invites (created_by);

alter table public.dorm_invites enable row level security;

-- The creator, and the dorm_admin of the room's dorm. The room lookup runs with the caller's
-- rights: a dorm_admin can read the rooms of their dorm, anyone else gets null here.
create policy "Creators and dorm admins can read invites"
  on public.dorm_invites
  for select
  to authenticated
  using (
    created_by = (select auth.uid())
    or public.is_dorm_admin((select r.dorm_id from public.dorm_rooms r where r.id = dorm_room_id))
  );

-- No write policies: only the functions below write. The privileges are revoked as well, so a
-- direct write (or any anon access) fails loudly.
revoke all on public.dorm_invites from anon;
revoke insert, update, delete, truncate on public.dorm_invites from authenticated;

-- create_dorm_invite ------------------------------------------------------------------------------
-- A code for a room: p_dorm_room_id, or the caller's own room when null. max_uses = the free
-- places in the room now. Raises not_member (not allowed to invite into that room) or room_full.
create or replace function public.create_dorm_invite(p_dorm_room_id uuid default null)
returns table (code text, expires_at timestamptz, max_uses integer, uses integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- No 0/O/1/I/L: they are easy to misread when a code is dictated or copied by hand.
  c_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c_length constant integer := 8;
  v_user uuid := (select auth.uid());
  v_room_id uuid := coalesce(p_dorm_room_id, public.my_dorm_room_id());
  v_room public.dorm_rooms%rowtype;
  v_free integer;
  v_code text;
  v_bytes bytea;
  v_byte integer;
  v_invite public.dorm_invites%rowtype;
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member';
  end if;

  -- Locks the room, so creating and redeeming codes for it happen one at a time.
  select * into v_room from public.dorm_rooms r where r.id = v_room_id for update;
  -- "is not distinct from", not "=": for someone without a room my_dorm_room_id() is null, and
  -- "not (null or false)" is null, which IF treats as false and would let them through.
  if not found
     or not (v_room.id is not distinct from public.my_dorm_room_id()
             or public.is_dorm_admin(v_room.dorm_id)) then
    raise exception 'not_member';
  end if;

  select v_room.capacity - count(*)::integer
  into v_free
  from public.dorm_members m
  where m.dorm_room_id = v_room.id
    and m.left_at is null;

  if v_free <= 0 then
    raise exception 'room_full';
  end if;

  loop
    v_code := '';
    while char_length(v_code) < c_length loop
      v_bytes := extensions.gen_random_bytes(16);
      for i in 0 .. 15 loop
        v_byte := get_byte(v_bytes, i);
        -- 248 = 8 * 31: skipping the bytes above it keeps every character equally likely.
        if v_byte < 248 and char_length(v_code) < c_length then
          v_code := v_code || substr(c_alphabet, v_byte % 31 + 1, 1);
        end if;
      end loop;
    end loop;

    begin
      insert into public.dorm_invites (dorm_room_id, code, created_by, max_uses)
      values (v_room.id, v_code, v_user, v_free)
      returning * into v_invite;
      exit;
    exception when unique_violation then
      -- The same code already exists (about 1 in 850 billion): draw another one.
    end;
  end loop;

  return query select v_invite.code, v_invite.expires_at, v_invite.max_uses, v_invite.uses;
end;
$$;

-- redeem_dorm_invite ------------------------------------------------------------------------------
-- Joins the room of a code and returns the room id. Everything happens in this one transaction,
-- with the invite and the room locked, so two people cannot take the last place at once.
-- Errors, checked in this order: already_member, invalid_code, revoked, expired, used_up,
-- room_full. The code is read without spaces and in capitals ("  demo2026 " works).
create or replace function public.redeem_dorm_invite(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_invite public.dorm_invites%rowtype;
  v_room public.dorm_rooms%rowtype;
  v_members integer;
begin
  if v_user is null then
    raise exception 'not_signed_in';
  end if;

  if exists (
    select 1 from public.dorm_members m where m.user_id = v_user and m.left_at is null
  ) then
    raise exception 'already_member';
  end if;

  select * into v_invite
  from public.dorm_invites i
  where i.code = upper(btrim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'invalid_code';
  end if;
  if v_invite.revoked_at is not null then
    raise exception 'revoked';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'expired';
  end if;
  if v_invite.uses >= v_invite.max_uses then
    raise exception 'used_up';
  end if;

  select * into v_room from public.dorm_rooms r where r.id = v_invite.dorm_room_id for update;

  select count(*)::integer
  into v_members
  from public.dorm_members m
  where m.dorm_room_id = v_room.id
    and m.left_at is null;

  if v_members >= v_room.capacity then
    raise exception 'room_full';
  end if;

  begin
    insert into public.dorm_members (user_id, dorm_room_id) values (v_user, v_room.id);
  exception when unique_violation then
    -- Joined another room in a parallel transaction (one active membership per person).
    raise exception 'already_member';
  end;

  update public.dorm_invites set uses = uses + 1 where id = v_invite.id;

  return v_room.id;
end;
$$;

-- revoke_dorm_invite ------------------------------------------------------------------------------
-- Stops a code from working. Only its creator or the dorm_admin of the room's dorm.
-- Errors: invalid_code, not_allowed. Revoking a revoked code again changes nothing.
create or replace function public.revoke_dorm_invite(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_invite public.dorm_invites%rowtype;
  v_dorm_id uuid;
begin
  select * into v_invite
  from public.dorm_invites i
  where i.code = upper(btrim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'invalid_code';
  end if;

  select r.dorm_id into v_dorm_id from public.dorm_rooms r where r.id = v_invite.dorm_room_id;

  if v_user is null or not (v_invite.created_by = v_user or public.is_dorm_admin(v_dorm_id)) then
    raise exception 'not_allowed';
  end if;

  update public.dorm_invites
  set revoked_at = coalesce(revoked_at, now())
  where id = v_invite.id;
end;
$$;

-- leave_dorm_room ---------------------------------------------------------------------------------
-- Ends the caller's active membership (the row stays, with left_at), and revokes the codes they
-- made for that room that still work: someone who moved out should not keep letting people in.
-- Error: not_member. The migration laundry_bookings (TODO-44) replaces this function so it also
-- cancels the caller's future laundry bookings.
create or replace function public.leave_dorm_room()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_member public.dorm_members%rowtype;
begin
  select * into v_member
  from public.dorm_members m
  where m.user_id = v_user
    and m.left_at is null
  for update;

  if not found then
    raise exception 'not_member';
  end if;

  update public.dorm_members set left_at = now() where id = v_member.id;

  update public.dorm_invites
  set revoked_at = now()
  where created_by = v_user
    and dorm_room_id = v_member.dorm_room_id
    and revoked_at is null;
end;
$$;

revoke all on function public.create_dorm_invite(uuid) from public, anon;
revoke all on function public.redeem_dorm_invite(text) from public, anon;
revoke all on function public.revoke_dorm_invite(text) from public, anon;
revoke all on function public.leave_dorm_room() from public, anon;
grant execute on function public.create_dorm_invite(uuid) to authenticated;
grant execute on function public.redeem_dorm_invite(text) to authenticated;
grant execute on function public.revoke_dorm_invite(text) to authenticated;
grant execute on function public.leave_dorm_room() to authenticated;
