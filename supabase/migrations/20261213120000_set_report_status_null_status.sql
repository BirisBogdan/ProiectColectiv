-- TODO-59: closing out the stage 5 backend. Fixes set_report_status (TODO-46) for a null status.
--
-- The transition check was `if not (status = 'sent' and p_status in (...) or ...)`. With
-- p_status null, `p_status in (...)` is null, `not (null or false)` is null, and IF treats null as
-- false, so the check let it through (the trap of CLAUDE.md §3.8). The update then failed on the
-- not-null constraint of status (23502), which the app shows as "failed" instead of
-- invalid_transition. Only the check changes: coalesce(..., false) makes "unknown" mean "not
-- allowed". Same signature, so database.types.ts does not change.

create or replace function public.set_report_status(p_report_id uuid, p_status text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_report public.maintenance_reports%rowtype;
begin
  select * into v_report from public.maintenance_reports r where r.id = p_report_id for update;

  if not found then
    raise exception 'not_found';
  end if;
  if not public.is_dorm_admin(v_report.dorm_id) then
    raise exception 'not_dorm_admin';
  end if;
  if not coalesce(
    (v_report.status = 'sent' and p_status in ('in_progress', 'resolved'))
    or (v_report.status = 'in_progress' and p_status = 'resolved'),
    false
  ) then
    raise exception 'invalid_transition';
  end if;

  update public.maintenance_reports
  set status = p_status,
      status_changed_at = now(),
      resolved_at = case when p_status = 'resolved' then now() end
  where id = v_report.id;
end;
$$;

-- create or replace keeps the grants of TODO-46; repeated here so this file stands on its own.
revoke all on function public.set_report_status(uuid, text) from public, anon;
grant execute on function public.set_report_status(uuid, text) to authenticated;
