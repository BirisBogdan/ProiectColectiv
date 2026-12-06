-- TODO-47 (backlog #44): the automatic email to the dorm administrator about a new
-- maintenance report. This migration holds the data side: where the email goes, and the two
-- columns that show what was sent. The Edge Function is supabase/functions/maintenance-report-email.
--
-- The administrator's address is configuration, not something anyone types in the app
-- (CLAUDE.md section 3.9): a row here is added by whoever runs the project, with SQL.

create table public.dorm_admin_contacts (
  dorm_id uuid primary key references public.dorms (id) on delete cascade,
  email text not null
    constraint dorm_admin_contacts_email check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  name text null
    constraint dorm_admin_contacts_name check (char_length(name) between 1 and 100)
);

comment on table public.dorm_admin_contacts is
  'Where the maintenance report emails of a dorm go (TODO-47). Read only by the Edge Function '
  'with service_role: no client can read or write it. It holds personal data of the administrator.';

alter table public.dorm_admin_contacts enable row level security;
-- No policies and no privileges for clients: only service_role (and postgres) can touch it.
revoke all on public.dorm_admin_contacts from anon, authenticated;

-- What happened to the email of a report. Both are null until the Edge Function has tried.
--   emailed_at: when the email was sent (or written to the console locally).
--   email_error: why no email was sent (no contact, sending failed, or the anti-spam rule).
-- Written only by the Edge Function, with service_role. Nobody else can write to the table.
alter table public.maintenance_reports
  add column emailed_at timestamptz null,
  add column email_error text null;
