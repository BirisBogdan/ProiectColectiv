-- TODO-72 (backlog #44, #10 in part): the automatic emails about room requests. This migration holds
-- the data side: where the faculty's emails go, and the column that stops a decision from being
-- emailed twice. The Edge Function is supabase/functions/room-request-email.
--
-- The faculty's address is configuration, not something anyone types in the app (CLAUDE.md
-- section 3.9): a row here is added by whoever runs the project, with SQL.

create table public.faculty_admin_contacts (
  faculty_id text primary key references public.faculties (id) on delete cascade,
  email text not null
    constraint faculty_admin_contacts_email check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  name text null
    constraint faculty_admin_contacts_name check (char_length(name) between 1 and 100)
);

comment on table public.faculty_admin_contacts is
  'Where the room request emails of a faculty go (TODO-72): the secretariat or the dean''s office. '
  'Read only by the Edge Function with service_role: no client can read or write it. It can hold '
  'personal data of the person who answers there.';

alter table public.faculty_admin_contacts enable row level security;
-- No policies and no privileges for clients: only service_role (and postgres) can touch it.
revoke all on public.faculty_admin_contacts from anon, authenticated;

-- The status a request was last emailed about. The Edge Function sets it, with service_role, right
-- before it sends: 'pending' after the email to the faculty, 'approved' | 'rejected' | 'cancelled'
-- after the email to the student. A second webhook call for the same status finds it already set
-- and sends nothing, which is the rule "at most one email per request and per change of status".
-- It stays null for requests created before this migration and for the demo rows of seed.sql.
alter table public.room_requests
  add column notified_status text null
    constraint room_requests_notified_status check (
      notified_status is null or notified_status in ('pending', 'approved', 'rejected', 'cancelled')
    );

comment on column public.room_requests.notified_status is
  'The status the last email was about (TODO-72). Written only by the room-request-email Edge '
  'Function with service_role; it is how the function avoids a second email for the same status.';
