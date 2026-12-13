-- TODO-61 (backlog #49): explicit consent to the privacy policy, recorded with the version of the
-- text and the time (CLAUDE.md §3.10). A new version of the text means everyone accepts again.
-- The policy text is docs/privacy-policy.md; its version is current_policy_version() below.
--
-- The rule lives in the database: a signed-in user without consent to the current version cannot
-- write new dorm data (join a room, book the laundry, report, post, add an expense, ask or offer
-- to lend, ...). It is a trigger on the tables, not a check in each function, so it holds for
-- every writer and every future function that writes these tables. Errors: consent_required
-- (errcode P0001, the key as the message, like the other dorm functions).
--
-- Leaving, cancelling and deleting never need consent: a user who did not accept the new text
-- must still be able to take their data out (TODO-62).

-- The version of docs/privacy-policy.md that users must have accepted. The one place it is
-- defined: when the text changes, a new migration replaces this function with the new version
-- (and updates the version line at the top of docs/privacy-policy.md).
create or replace function public.current_policy_version()
returns text
language sql
immutable
set search_path = ''
as $$
  select '2026-12'::text;
$$;

create table public.consents (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  policy_version text not null
    constraint consents_policy_version check (char_length(policy_version) between 1 and 20),
  accepted_at timestamptz not null default now(),
  primary key (user_id, policy_version)
);

comment on table public.consents is
  'Accepted versions of the privacy policy (TODO-61, CLAUDE.md §3.10). Append-only from the app: '
  'nobody updates or deletes a row. Holds user data: add it to the account deletion function '
  '(TODO-62).';

alter table public.consents enable row level security;

create policy "Users can read their own consents"
  on public.consents
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Only your own row, only for the current version. accepted_at is not granted, so it is always
-- the server's now() and cannot be backdated.
create policy "Users can accept the current policy for themselves"
  on public.consents
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and policy_version = public.current_policy_version()
  );

revoke all on public.consents from anon, authenticated;
grant select on public.consents to authenticated;
grant insert (user_id, policy_version) on public.consents to authenticated;

-- has_current_consent ----------------------------------------------------------------------------
-- Has the caller accepted the current version? False for anon.
create or replace function public.has_current_consent()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.consents c
    where c.user_id = (select auth.uid())
      and c.policy_version = public.current_policy_version()
  );
$$;

-- my_consent_status ------------------------------------------------------------------------------
-- For the consent page (TODO-65): the current version, and when the caller accepted it (null if
-- not yet). Always exactly one row.
create or replace function public.my_consent_status()
returns table (current_version text, accepted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.current_policy_version(),
    (
      select c.accepted_at
      from public.consents c
      where c.user_id = (select auth.uid())
        and c.policy_version = public.current_policy_version()
    );
$$;

-- accept_consent ---------------------------------------------------------------------------------
-- The caller accepts version p_version of the policy. It must be the current one: a page that
-- showed an older text gets invalid_version and has to show the new text first. Accepting again
-- keeps the first time. Returns when it was accepted. Errors: not_signed_in, invalid_version.
create or replace function public.accept_consent(p_version text)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_at timestamptz;
begin
  if v_user is null then
    raise exception 'not_signed_in';
  end if;
  if p_version is distinct from public.current_policy_version() then
    raise exception 'invalid_version';
  end if;

  insert into public.consents (user_id, policy_version)
  values (v_user, p_version)
  on conflict (user_id, policy_version) do nothing;

  select c.accepted_at into v_at
  from public.consents c
  where c.user_id = v_user and c.policy_version = p_version;

  return v_at;
end;
$$;

-- The rule on the dorm tables --------------------------------------------------------------------
-- Fires when a signed-in user writes a row that is theirs (the column named by the trigger's
-- argument equals auth.uid()). Writes by the seed, migrations, service_role or a dorm_admin
-- acting on someone else's row are not checked here. On update, only when that column changes
-- (offer_to_lend sets lender_id).
create or replace function public.require_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_owner text := to_jsonb(new) ->> tg_argv[0];
begin
  if v_user is null
     or coalesce(auth.jwt() ->> 'role', '') <> 'authenticated'
     or v_owner is distinct from v_user::text then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_owner is not distinct from (to_jsonb(old) ->> tg_argv[0]) then
    return new;
  end if;
  if not public.has_current_consent() then
    raise exception 'consent_required';
  end if;
  return new;
end;
$$;

-- Joining a room (redeem_invite) and creating an invite.
create trigger dorm_members_require_consent
  before insert on public.dorm_members
  for each row execute function public.require_consent('user_id');
create trigger dorm_invites_require_consent
  before insert on public.dorm_invites
  for each row execute function public.require_consent('created_by');
-- The laundry: bookings (book_laundry_slot) and machine reports (report_machine_issue).
create trigger laundry_bookings_require_consent
  before insert on public.laundry_bookings
  for each row execute function public.require_consent('user_id');
create trigger laundry_machine_issues_require_consent
  before insert on public.laundry_machine_issues
  for each row execute function public.require_consent('user_id');
-- Maintenance reports (create_maintenance_report).
create trigger maintenance_reports_require_consent
  before insert on public.maintenance_reports
  for each row execute function public.require_consent('user_id');
-- Announcements (post_announcement).
create trigger announcements_require_consent
  before insert on public.announcements
  for each row execute function public.require_consent('author_id');
-- Expenses (add_expense: who records it) and settlements (record_settlement: who paid back).
create trigger expenses_require_consent
  before insert on public.expenses
  for each row execute function public.require_consent('created_by');
create trigger settlements_require_consent
  before insert on public.settlements
  for each row execute function public.require_consent('from_user');
-- Loans: asking (ask_to_borrow) and offering (offer_to_lend sets lender_id).
create trigger loan_requests_require_consent
  before insert on public.loan_requests
  for each row execute function public.require_consent('requester_id');
create trigger loan_requests_lender_require_consent
  before update of lender_id on public.loan_requests
  for each row execute function public.require_consent('lender_id');

revoke all on function public.require_consent() from public, anon, authenticated;
revoke all on function public.has_current_consent() from public, anon;
revoke all on function public.my_consent_status() from public, anon;
revoke all on function public.accept_consent(text) from public, anon;
grant execute on function public.current_policy_version() to anon, authenticated;
grant execute on function public.has_current_consent() to authenticated;
grant execute on function public.my_consent_status() to authenticated;
grant execute on function public.accept_consent(text) to authenticated;
