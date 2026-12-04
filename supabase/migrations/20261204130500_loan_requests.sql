-- TODO-50 (backlog #47): borrowing things between neighbours ("does anyone have an iron?").
-- An open request is seen by the whole dorm; the first neighbour who offers takes it; once
-- accepted, only the two of them see it, and each sees the other's room number for the handover.
-- Errors are raised with errcode P0001 and the error key as the message, like TODO-43.

-- How long a request stays open. The one place it is defined.
create or replace function public.loan_request_lifetime()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '3 days';
$$;

create table public.loan_requests (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms (id) on delete cascade,
  -- The requester's floor when they asked; the board shows requests from your floor first.
  floor integer null,
  requester_id uuid not null references auth.users (id) on delete cascade,
  item text not null
    constraint loan_requests_item check (char_length(item) between 2 and 80),
  note text null
    constraint loan_requests_note check (char_length(note) <= 300),
  needed_until timestamptz null,
  -- 'expired' is not written by a job: an open request older than loan_request_lifetime() counts
  -- as expired everywhere (board, limits, offers). The value is there for a future cleanup job.
  status text not null default 'open'
    constraint loan_requests_status check (status in ('open', 'accepted', 'returned', 'cancelled', 'expired')),
  lender_id uuid null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz null,
  returned_at timestamptz null,
  constraint loan_requests_not_own check (lender_id is distinct from requester_id),
  constraint loan_requests_lender check ((status in ('accepted', 'returned')) = (lender_id is not null))
);

comment on table public.loan_requests is
  'Lending between neighbours (TODO-50). Written only by ask_to_borrow, offer_to_lend, '
  'mark_returned and cancel_loan_request. Holds user data: add it to the account deletion '
  'function when that exists (CLAUDE.md §3.10).';

create index loan_requests_dorm_open_idx on public.loan_requests (dorm_id, created_at desc)
  where status = 'open';
create index loan_requests_requester_idx on public.loan_requests (requester_id);
create index loan_requests_lender_idx on public.loan_requests (lender_id);

alter table public.loan_requests enable row level security;

-- Open requests: the whole dorm. Any other state: only the two people involved.
create policy "Dorm members see open requests, the two people see the rest"
  on public.loan_requests
  for select
  to authenticated
  using (
    requester_id = (select auth.uid())
    or lender_id = (select auth.uid())
    or (
      status = 'open'
      and created_at > now() - public.loan_request_lifetime()
      and public.is_dorm_member(dorm_id)
    )
  );

revoke all on public.loan_requests from anon;
revoke insert, update, delete, truncate on public.loan_requests from authenticated;

-- ask_to_borrow -----------------------------------------------------------------------------------
-- Posts a request to the caller's dorm. At most 3 open requests per person.
-- Errors: not_member, invalid (item not 2..80 characters, note over 300, needed_until in the
-- past), too_many_requests. Returns the request id.
create or replace function public.ask_to_borrow(
  p_item text,
  p_note text default null,
  p_needed_until timestamptz default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_max_open constant integer := 3;
  v_user uuid := (select auth.uid());
  v_room public.dorm_rooms%rowtype;
  v_item text := btrim(coalesce(p_item, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select r.* into v_room
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = v_user
    and m.left_at is null;

  if v_user is null or not found then
    raise exception 'not_member';
  end if;

  if char_length(v_item) not between 2 and 80
     or coalesce(char_length(v_note), 0) > 300
     or p_needed_until <= now() then
    raise exception 'invalid';
  end if;

  perform 1 from public.profiles p where p.id = v_user for update;

  if (
    select count(*)
    from public.loan_requests l
    where l.requester_id = v_user
      and l.status = 'open'
      and l.created_at > now() - public.loan_request_lifetime()
  ) >= c_max_open then
    raise exception 'too_many_requests';
  end if;

  insert into public.loan_requests (dorm_id, floor, requester_id, item, note, needed_until)
  values (v_room.dorm_id, v_room.floor, v_user, v_item, v_note, p_needed_until)
  returning id into v_id;

  return v_id;
end;
$$;

-- offer_to_lend -----------------------------------------------------------------------------------
-- "I have one": the first neighbour to offer takes the request. The request row is locked, so
-- when two people offer at the same moment the second one waits and then gets already_taken.
-- Errors: not_found (unknown, or not in the caller's dorm), own_request, already_taken, expired.
create or replace function public.offer_to_lend(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_request public.loan_requests%rowtype;
begin
  select * into v_request from public.loan_requests l where l.id = p_request_id for update;

  if not found or v_user is null or not public.is_dorm_member(v_request.dorm_id) then
    raise exception 'not_found';
  end if;
  if v_request.requester_id = v_user then
    raise exception 'own_request';
  end if;
  if v_request.status <> 'open' then
    raise exception 'already_taken';
  end if;
  if v_request.created_at <= now() - public.loan_request_lifetime() then
    raise exception 'expired';
  end if;

  update public.loan_requests
  set status = 'accepted', lender_id = v_user, accepted_at = now()
  where id = v_request.id;
end;
$$;

-- mark_returned -----------------------------------------------------------------------------------
-- The owner of the thing (lender_id) confirms they got it back.
-- Errors: not_found (not a request you are part of), not_allowed (you are the borrower),
-- not_accepted.
create or replace function public.mark_returned(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_request public.loan_requests%rowtype;
begin
  select * into v_request from public.loan_requests l where l.id = p_request_id for update;

  if not found or v_user is null
     or not (v_request.requester_id = v_user or v_request.lender_id is not distinct from v_user) then
    raise exception 'not_found';
  end if;
  if v_request.lender_id is distinct from v_user then
    raise exception 'not_allowed';
  end if;
  if v_request.status <> 'accepted' then
    raise exception 'not_accepted';
  end if;

  update public.loan_requests set status = 'returned', returned_at = now() where id = v_request.id;
end;
$$;

-- cancel_loan_request -----------------------------------------------------------------------------
-- The requester withdraws a request nobody has taken yet. Errors: not_found (not your request),
-- not_open (already taken, returned or cancelled).
create or replace function public.cancel_loan_request(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_request public.loan_requests%rowtype;
begin
  select * into v_request
  from public.loan_requests l
  where l.id = p_request_id
    and l.requester_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'not_found';
  end if;
  if v_request.status <> 'open' then
    raise exception 'not_open';
  end if;

  update public.loan_requests set status = 'cancelled' where id = v_request.id;
end;
$$;

-- dorm_loan_board ---------------------------------------------------------------------------------
-- The open, unexpired requests of the caller's dorm: those from the caller's floor first, then
-- the newest. The requester appears only by display name. Error: not_member.
create or replace function public.dorm_loan_board()
returns table (
  id uuid,
  item text,
  note text,
  needed_until timestamptz,
  floor integer,
  requester_name text,
  created_at timestamptz,
  expires_at timestamptz,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_dorm_id uuid;
  v_floor integer;
begin
  select r.dorm_id, r.floor into v_dorm_id, v_floor
  from public.dorm_members m
  join public.dorm_rooms r on r.id = m.dorm_room_id
  where m.user_id = v_user
    and m.left_at is null;

  if v_dorm_id is null then
    raise exception 'not_member';
  end if;

  return query
  select
    l.id,
    l.item,
    l.note,
    l.needed_until,
    l.floor,
    p.display_name,
    l.created_at,
    l.created_at + public.loan_request_lifetime(),
    l.requester_id = v_user
  from public.loan_requests l
  join public.profiles p on p.id = l.requester_id
  where l.dorm_id = v_dorm_id
    and l.status = 'open'
    and l.created_at > now() - public.loan_request_lifetime()
  order by (l.floor is not distinct from v_floor) desc, l.created_at desc;
end;
$$;

-- my_loans ----------------------------------------------------------------------------------------
-- The caller's own requests (open, accepted, or returned in the last 30 days) and the loans they
-- gave. For the handover, each side sees the other's display name and current room number,
-- nothing else. role: 'borrower' (my request) or 'lender'.
create or replace function public.my_loans()
returns table (
  id uuid,
  item text,
  note text,
  status text,
  role text,
  other_name text,
  other_room_number text,
  needed_until timestamptz,
  created_at timestamptz,
  accepted_at timestamptz,
  returned_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_member';
  end if;

  return query
  select
    l.id,
    l.item,
    l.note,
    l.status,
    case when l.requester_id = v_user then 'borrower' else 'lender' end,
    p.display_name,
    r.number,
    l.needed_until,
    l.created_at,
    l.accepted_at,
    l.returned_at
  from public.loan_requests l
  left join public.profiles p
    on p.id = case when l.requester_id = v_user then l.lender_id else l.requester_id end
  left join public.dorm_members m
    on m.user_id = p.id and m.left_at is null
  left join public.dorm_rooms r on r.id = m.dorm_room_id
  where (l.requester_id = v_user or l.lender_id = v_user)
    and (
      l.status = 'accepted'
      or (l.status = 'open' and l.created_at > now() - public.loan_request_lifetime())
      or (l.status = 'returned' and l.returned_at > now() - interval '30 days')
    )
  order by case l.status when 'accepted' then 0 when 'open' then 1 else 2 end, l.created_at desc;
end;
$$;

revoke all on function public.loan_request_lifetime() from public, anon;
revoke all on function public.ask_to_borrow(text, text, timestamptz) from public, anon;
revoke all on function public.offer_to_lend(uuid) from public, anon;
revoke all on function public.mark_returned(uuid) from public, anon;
revoke all on function public.cancel_loan_request(uuid) from public, anon;
revoke all on function public.dorm_loan_board() from public, anon;
revoke all on function public.my_loans() from public, anon;
grant execute on function public.loan_request_lifetime() to authenticated;
grant execute on function public.ask_to_borrow(text, text, timestamptz) to authenticated;
grant execute on function public.offer_to_lend(uuid) to authenticated;
grant execute on function public.mark_returned(uuid) to authenticated;
grant execute on function public.cancel_loan_request(uuid) to authenticated;
grant execute on function public.dorm_loan_board() to authenticated;
grant execute on function public.my_loans() to authenticated;
