-- TODO-49 (backlog #46): shared expenses of a dorm room (detergent, toilet paper, a fridge) and
-- who owes whom. The app only keeps notes: no money moves through it, there are no payment links
-- (CLAUDE.md §1 point 3, the same rule as the "money" exchange of Module B, §3.5).
--
-- Everything is in bani (1/100 of a leu), as integers, so there are no rounding errors.
-- A balance is computed from the rows (room_balances), never stored.
--
-- Leaving the room (leave_dorm_room) deletes nothing here: the person's expenses and settlements
-- stay, and their balance stays visible to the roommates who are still there, so a debt does not
-- disappear when someone moves out. The person who left no longer sees the room's expenses.
--
-- Errors are raised with errcode P0001 and the error key as the message, like TODO-43.

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  dorm_room_id uuid not null references public.dorm_rooms (id) on delete cascade,
  paid_by uuid not null references auth.users (id) on delete cascade,
  amount_cents integer not null
    constraint expenses_amount check (amount_cents > 0),
  description text not null
    constraint expenses_description check (char_length(description) between 2 and 120),
  spent_on date not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Set by delete_expense; a deleted expense no longer counts in the balances.
  deleted_at timestamptz null
);

-- Who shares an expense, and how much. The shares add up to the expense's amount: add_expense
-- writes them in the same transaction (a constraint cannot compare rows of two tables).
create table public.expense_splits (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  share_cents integer not null
    constraint expense_splits_share check (share_cents >= 0),
  primary key (expense_id, user_id)
);

-- "I gave them the money": a payment between two roommates, outside the app.
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  dorm_room_id uuid not null references public.dorm_rooms (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  amount_cents integer not null
    constraint settlements_amount check (amount_cents > 0),
  created_at timestamptz not null default now(),
  constraint settlements_two_people check (from_user <> to_user)
);

comment on table public.expenses is
  'Shared expenses of a dorm room (TODO-49); notes only, no money moves through the app. Holds '
  'user data, like expense_splits and settlements: add them to the account deletion function when '
  'that exists (CLAUDE.md §3.10).';

create index expenses_room_idx on public.expenses (dorm_room_id, spent_on desc) where deleted_at is null;
create index expense_splits_user_idx on public.expense_splits (user_id);
create index settlements_room_idx on public.settlements (dorm_room_id);

alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;

-- Only the people who live in the room now.
create policy "Roommates can read the room's expenses"
  on public.expenses
  for select
  to authenticated
  using (dorm_room_id = public.my_dorm_room_id());

create policy "Roommates can read the room's expense splits"
  on public.expense_splits
  for select
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id and e.dorm_room_id = public.my_dorm_room_id()
    )
  );

create policy "Roommates can read the room's settlements"
  on public.settlements
  for select
  to authenticated
  using (dorm_room_id = public.my_dorm_room_id());

revoke all on public.expenses, public.expense_splits, public.settlements from anon;
revoke insert, update, delete, truncate on public.expenses, public.expense_splits, public.settlements
  from authenticated;

-- add_expense -------------------------------------------------------------------------------------
-- Records an expense of the caller's room, split equally. p_paid_by: who paid (null = the caller);
-- p_split_between: who shares it. Both must live in the room now. The few bani that do not divide
-- equally go to the person who paid (10 lei among 3: 334 + 333 + 333 when the payer shares it);
-- if the payer does not share it, one ban each to the first people in the list.
-- Errors: not_member, invalid (amount not 1..10 000 000 bani, description not 2..120 characters,
-- a date in the future, an empty split, or someone who does not live in the room).
create or replace function public.add_expense(
  p_amount_cents integer,
  p_description text,
  p_spent_on date,
  p_paid_by uuid,
  p_split_between uuid[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_room_id uuid := public.my_dorm_room_id();
  v_paid_by uuid := coalesce(p_paid_by, (select auth.uid()));
  v_description text := btrim(coalesce(p_description, ''));
  v_people uuid[];
  v_count integer;
  v_base integer;
  v_rest integer;
  v_id uuid;
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member';
  end if;

  select array_agg(distinct u order by u) into v_people
  from unnest(coalesce(p_split_between, '{}'::uuid[])) as u
  where u is not null;
  v_count := coalesce(cardinality(v_people), 0);

  if p_amount_cents is null
     or p_amount_cents not between 1 and 10000000
     or char_length(v_description) not between 2 and 120
     or p_spent_on is null
     or p_spent_on > (now() at time zone 'Europe/Bucharest')::date
     or v_count = 0
     -- Everyone named, payer included, must live in this room now.
     or exists (
       select 1
       from unnest(v_people || v_paid_by) as u
       where not exists (
         select 1 from public.dorm_members m
         where m.user_id = u and m.dorm_room_id = v_room_id and m.left_at is null
       )
     ) then
    raise exception 'invalid';
  end if;

  insert into public.expenses (dorm_room_id, paid_by, amount_cents, description, spent_on, created_by)
  values (v_room_id, v_paid_by, p_amount_cents, v_description, p_spent_on, v_user)
  returning id into v_id;

  v_base := p_amount_cents / v_count;
  v_rest := p_amount_cents - v_base * v_count;

  insert into public.expense_splits (expense_id, user_id, share_cents)
  select
    v_id,
    p.u,
    v_base + case
      when v_paid_by = any (v_people) then case when p.u = v_paid_by then v_rest else 0 end
      else case when p.n <= v_rest then 1 else 0 end
    end
  from unnest(v_people) with ordinality as p (u, n);

  return v_id;
end;
$$;

-- delete_expense ----------------------------------------------------------------------------------
-- Deletes an expense (deleted_at; the rows stay). Only who recorded it, within 48 hours.
-- Errors: not_found, not_allowed, too_late.
create or replace function public.delete_expense(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- After this long an expense stays, so nobody rewrites old accounts.
  c_window constant interval := interval '48 hours';
  v_expense public.expenses%rowtype;
begin
  select * into v_expense
  from public.expenses e
  where e.id = p_id
    and e.dorm_room_id = public.my_dorm_room_id()
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'not_found';
  end if;
  if v_expense.created_by <> (select auth.uid()) then
    raise exception 'not_allowed';
  end if;
  if v_expense.created_at < now() - c_window then
    raise exception 'too_late';
  end if;

  update public.expenses set deleted_at = now() where id = v_expense.id;
end;
$$;

-- record_settlement -------------------------------------------------------------------------------
-- "I gave p_to_user this much": the caller paid a roommate back. p_to_user may also be someone
-- who has left the room, so old debts can still be settled. Returns the settlement id.
-- Errors: not_member, invalid (amount not 1..10 000 000, yourself, or never lived in the room).
create or replace function public.record_settlement(p_to_user uuid, p_amount_cents integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_room_id uuid := public.my_dorm_room_id();
  v_id uuid;
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member';
  end if;
  if p_amount_cents is null
     or p_amount_cents not between 1 and 10000000
     or p_to_user is null
     or p_to_user = v_user
     or not exists (
       select 1 from public.dorm_members m
       where m.user_id = p_to_user and m.dorm_room_id = v_room_id
     ) then
    raise exception 'invalid';
  end if;

  insert into public.settlements (dorm_room_id, from_user, to_user, amount_cents)
  values (v_room_id, v_user, p_to_user, p_amount_cents)
  returning id into v_id;

  return v_id;
end;
$$;

-- room_balances -----------------------------------------------------------------------------------
-- How much each person of the caller's room has to receive (positive) or to give (negative), in
-- bani: what they paid, minus their shares, plus what they paid back, minus what they were paid
-- back. The balances of a room add up to 0. Lists the people who live there now and anyone who
-- left with expenses in the room (is_active false). The user ids are there so the UI can say who
-- paid and who shares an expense; they are shown to roommates only.
-- Error: not_member.
create or replace function public.room_balances()
returns table (user_id uuid, display_name text, balance_cents bigint, is_me boolean, is_active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_room_id uuid := public.my_dorm_room_id();
begin
  if v_user is null or v_room_id is null then
    raise exception 'not_member';
  end if;

  return query
  with movements (person, amount) as (
    select e.paid_by, e.amount_cents::bigint
    from public.expenses e
    where e.dorm_room_id = v_room_id and e.deleted_at is null
    union all
    select s.user_id, -s.share_cents::bigint
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.dorm_room_id = v_room_id and e.deleted_at is null
    union all
    select st.from_user, st.amount_cents::bigint
    from public.settlements st
    where st.dorm_room_id = v_room_id
    union all
    select st.to_user, -st.amount_cents::bigint
    from public.settlements st
    where st.dorm_room_id = v_room_id
    union all
    -- Everyone who lives there now appears, even with nothing recorded yet.
    select m.user_id, 0::bigint
    from public.dorm_members m
    where m.dorm_room_id = v_room_id and m.left_at is null
  )
  select
    mv.person,
    p.display_name,
    sum(mv.amount)::bigint,
    mv.person = v_user,
    exists (
      select 1 from public.dorm_members m
      where m.user_id = mv.person and m.dorm_room_id = v_room_id and m.left_at is null
    )
  from movements mv
  join public.profiles p on p.id = mv.person
  group by mv.person, p.display_name
  order by mv.person = v_user desc, p.display_name;
end;
$$;

revoke all on function public.add_expense(integer, text, date, uuid, uuid[]) from public, anon;
revoke all on function public.delete_expense(uuid) from public, anon;
revoke all on function public.record_settlement(uuid, integer) from public, anon;
revoke all on function public.room_balances() from public, anon;
grant execute on function public.add_expense(integer, text, date, uuid, uuid[]) to authenticated;
grant execute on function public.delete_expense(uuid) to authenticated;
grant execute on function public.record_settlement(uuid, integer) to authenticated;
grant execute on function public.room_balances() to authenticated;
