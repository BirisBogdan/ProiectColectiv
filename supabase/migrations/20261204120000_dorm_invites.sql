-- TODO-43: dorm invite codes (create, redeem, revoke) and leaving a room.
-- Joining a dorm room happens only through redeem_dorm_invite(), so nobody can book
-- laundry machines in a dorm they do not live in (CLAUDE.md §3.8).
--
-- Who creates codes (backlog #41): a dorm_admin for any room in their dorm, or an active
-- member for their own room only. That way the administrator invites the first resident
-- of a room, and roommates can invite each other.

create table public.dorm_invites (
  id uuid primary key default gen_random_uuid(),
  dorm_room_id uuid not null references public.dorm_rooms (id) on delete cascade,
  code text not null unique
    constraint dorm_invites_code_nonempty check (char_length(code) >= 4),
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  max_uses integer not null
    constraint dorm_invites_max_uses_positive check (max_uses >= 1),
  uses integer not null default 0
    constraint dorm_invites_uses_range check (uses >= 0 and uses <= max_uses),
  revoked_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint dorm_invites_expires_after_created check (expires_at > created_at),
  constraint dorm_invites_revoked_after_created check (revoked_at is null or revoked_at >= created_at)
);

comment on table public.dorm_invites is
  'Invite codes for joining a dorm room (TODO-43). Holds user data (created_by): deleted '
  'with the auth user (on delete cascade); add it to the account deletion function when '
  'that exists (CLAUDE.md §3.10).';

create index dorm_invites_room_idx on public.dorm_invites (dorm_room_id);

-- RLS --------------------------------------------------------------------------------------------

alter table public.dorm_invites enable row level security;

-- Only the creator and the dorm_admin of the invite's dorm may read an invite row.
create policy "Creators and dorm admins can read invites"
  on public.dorm_invites
  for select
  to authenticated
  using (
    created_by = (select auth.uid())
    or exists (
      select 1
      from public.dorm_rooms r
      where r.id = dorm_room_id
        and public.is_dorm_admin(r.dorm_id)
    )
  );

-- No direct writes: every change goes through the functions below.
revoke insert, update, delete, truncate on public.dorm_invites from anon, authenticated;

-- Functions --------------------------------------------------------------------------------------

-- Creates an 8-character invite code (no 0/O/1/I/L) for a dorm room.
-- If p_dorm_room_id is null, defaults to the caller's own active room.
-- Allowed for the dorm's dorm_admin (any room in that dorm) or an active member of that room.
-- Raises P0001 with message 'not_member' or 'room_full'.
create or replace function public.create_dorm_invite(p_dorm_room_id uuid default null)
returns table (
  code text,
  expires_at timestamptz,
  max_uses integer,
  uses integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Alphabet without 0/O/1/I/L, which are easy to misread when typed from a screen.
  c_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c_code_len constant integer := 8;
  v_user uuid := auth.uid();
  v_room_id uuid := coalesce(p_dorm_room_id, public.my_dorm_room_id());
  v_dorm_id uuid;
  v_capacity integer;
  v_occupied integer;
  v_free integer;
  v_bytes bytea;
  v_code text;
  v_attempt integer := 0;
  v_i integer;
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  select r.dorm_id, r.capacity
  into v_dorm_id, v_capacity
  from public.dorm_rooms r
  where r.id = v_room_id;

  if v_dorm_id is null then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  if not (coalesce(public.my_dorm_room_id() = v_room_id, false) or public.is_dorm_admin(v_dorm_id)) then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  select count(*)::integer
  into v_occupied
  from public.dorm_members m
  where m.dorm_room_id = v_room_id
    and m.left_at is null;

  v_free := v_capacity - v_occupied;
  if v_free <= 0 then
    raise exception 'room_full' using errcode = 'P0001';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_bytes := extensions.gen_random_bytes(c_code_len);
    v_code := '';
    for v_i in 0 .. (c_code_len - 1) loop
      v_code := v_code || substr(c_alphabet, (get_byte(v_bytes, v_i) % length(c_alphabet)) + 1, 1);
    end loop;

    begin
      return query
      insert into public.dorm_invites as i (dorm_room_id, code, created_by, max_uses)
      values (v_room_id, v_code, v_user, v_free)
      returning i.code, i.expires_at, i.max_uses, i.uses;
      return;
    exception
      when unique_violation then
        if v_attempt >= 5 then
          raise;
        end if;
    end;
  end loop;
end;
$$;

-- Redeems an invite code and joins its room in a single transaction (FOR UPDATE on the invite
-- and the room). Raises P0001 with distinct error messages:
--   already_member | invalid_code | revoked | expired | used_up | room_full
create or replace function public.redeem_dorm_invite(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_invite public.dorm_invites%rowtype;
  v_capacity integer;
  v_occupied integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  if public.my_dorm_room_id() is not null then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  if v_code = '' then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  select i.*
  into v_invite
  from public.dorm_invites i
  where i.code = v_code
  for update;

  if not found then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'revoked' using errcode = 'P0001';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'expired' using errcode = 'P0001';
  end if;

  if v_invite.uses >= v_invite.max_uses then
    raise exception 'used_up' using errcode = 'P0001';
  end if;

  -- Lock the room row so two concurrent redemptions cannot exceed capacity.
  select r.capacity
  into v_capacity
  from public.dorm_rooms r
  where r.id = v_invite.dorm_room_id
  for update;

  select count(*)::integer
  into v_occupied
  from public.dorm_members m
  where m.dorm_room_id = v_invite.dorm_room_id
    and m.left_at is null;

  if v_occupied >= v_capacity then
    raise exception 'room_full' using errcode = 'P0001';
  end if;

  begin
    insert into public.dorm_members (user_id, dorm_room_id)
    values (v_user, v_invite.dorm_room_id);
  exception
    when unique_violation then
      raise exception 'already_member' using errcode = 'P0001';
  end;

  update public.dorm_invites
  set uses = uses + 1
  where id = v_invite.id;

  return v_invite.dorm_room_id;
end;
$$;

-- Revokes an invite code. Allowed only for the creator or the dorm_admin of that dorm.
-- Raises P0001 with 'invalid_code' or 'not_allowed'.
create or replace function public.revoke_dorm_invite(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_invite_id uuid;
  v_created_by uuid;
  v_dorm_id uuid;
begin
  if v_user is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select i.id, i.created_by, r.dorm_id
  into v_invite_id, v_created_by, v_dorm_id
  from public.dorm_invites i
  join public.dorm_rooms r on r.id = i.dorm_room_id
  where i.code = v_code
  for update of i;

  if v_invite_id is null then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  if v_created_by <> v_user and not public.is_dorm_admin(v_dorm_id) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  update public.dorm_invites
  set revoked_at = coalesce(revoked_at, now())
  where id = v_invite_id;
end;
$$;

-- Leaves the caller's active dorm room (sets left_at on dorm_members).
-- Raises P0001 with 'not_member' if the caller has no active membership.
-- TODO(TODO-44): cancel the caller's future active laundry bookings when leaving.
create or replace function public.leave_dorm_room()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_member' using errcode = 'P0001';
  end if;

  update public.dorm_members m
  set left_at = now()
  where m.user_id = v_user
    and m.left_at is null;

  if not found then
    raise exception 'not_member' using errcode = 'P0001';
  end if;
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
