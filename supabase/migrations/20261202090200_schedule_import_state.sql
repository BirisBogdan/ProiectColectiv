-- TODO-27: what the importer needs to know before it writes: how many rows the faculty's active
-- batch has (for the 70% check) and which room codes exist (for the "every code is known" check).
-- One call instead of two table reads, with the same rule as the other importer functions:
-- only service_role (the importer) or postgres (local) may call it.

create or replace function public.schedule_import_state(p_faculty_id text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'active_row_count',
      (select count(*)::int
       from public.room_schedule rs
       join public.schedule_import_batches b on b.id = rs.batch_id
       where b.faculty_id = p_faculty_id and b.status = 'active'),
    'room_codes',
      coalesce((select jsonb_agg(r.code order by r.code) from public.rooms r), '[]'::jsonb)
  );
$$;

revoke execute on function public.schedule_import_state(text) from public, anon, authenticated;
grant execute on function public.schedule_import_state(text) to service_role;
