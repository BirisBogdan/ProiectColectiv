-- TODO-57: reminder email before a laundry slot.
-- remind: the student's choice (default on). reminder_sent_at: set by the laundry-reminders Edge
-- Function when it claims the booking, so one booking never gets two emails.

alter table public.laundry_bookings
  add column remind boolean not null default true,
  add column reminder_sent_at timestamptz null;

comment on column public.laundry_bookings.remind is
  'TODO-57: the student wants an email 30 minutes before the slot (default true).';
comment on column public.laundry_bookings.reminder_sent_at is
  'TODO-57: when the reminder was claimed by laundry-reminders; null until then.';

-- The student turns the reminder on or off for one of their own upcoming bookings.
-- Raises P0001 'not_found' when the booking is not theirs, not active or already started.
create or replace function public.set_laundry_reminder(p_booking_id uuid, p_remind boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or p_remind is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  update public.laundry_bookings b
  set remind = p_remind
  where b.id = p_booking_id
    and b.user_id = v_user
    and b.status = 'active'
    and b.starts_at > now();

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.set_laundry_reminder(uuid, boolean) from public, anon;
grant execute on function public.set_laundry_reminder(uuid, boolean) to authenticated;
