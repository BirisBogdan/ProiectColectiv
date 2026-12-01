-- TODO-27: the two ways an import ends. The importer (schedule_import/load.py) checks the rows
-- first, then calls exactly one of these functions, so room_schedule never holds the rows of a
-- batch that is not active, and room_status needs no change.
--
--   activate_schedule_batch(faculty, rows)  the checks passed: in ONE transaction, write the new
--       batch and its rows, mark it active, mark the faculty's previous active batch rejected
--       ("replaced by ...") and delete that batch's rows. If anything fails, nothing changes.
--   reject_schedule_batch(faculty, count, reason)  the checks failed: record the batch with its
--       reason and write no rows. The active batch is not touched (CLAUDE.md section 3.3).
--
-- Only service_role (the importer) or postgres (local) may call them.

create or replace function public.activate_schedule_batch(
  p_faculty_id text,
  p_rows jsonb
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_batch_id bigint;
  v_old_ids bigint[];
  v_unknown text;
begin
  -- An empty batch would empty the timetable and make every room look free.
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'a batch needs at least one row (use reject_schedule_batch to record a failed import)';
  end if;

  -- Two imports of the same faculty at the same time wait for each other.
  perform pg_advisory_xact_lock(hashtext('schedule_import:' || p_faculty_id));

  -- The importer checks this first; the database checks it again, because a wrong room code
  -- would silently drop rows in the join below.
  select string_agg(distinct x.room_code, ', ' order by x.room_code)
  into v_unknown
  from jsonb_to_recordset(p_rows) as x (room_code text)
  where not exists (select 1 from public.rooms r where r.code = x.room_code);

  if v_unknown is not null then
    raise exception 'unknown room codes: %', v_unknown;
  end if;

  insert into public.schedule_import_batches (faculty_id, row_count, status)
  values (p_faculty_id, jsonb_array_length(p_rows), 'pending')
  returning id into v_batch_id;

  insert into public.room_schedule (batch_id, room_id, day, start_time, end_time, subject, group_name, parity)
  select v_batch_id, r.id, x.day, x.start_time::time, x.end_time::time, x.subject, x.group_name, x.parity
  from jsonb_to_recordset(p_rows) as x (
    room_code text, day smallint, start_time text, end_time text,
    subject text, group_name text, parity text
  )
  join public.rooms r on r.code = x.room_code;

  select coalesce(array_agg(b.id), '{}')
  into v_old_ids
  from public.schedule_import_batches b
  where b.faculty_id = p_faculty_id and b.status = 'active';

  -- The old batch goes first: there may be only one active batch per faculty.
  update public.schedule_import_batches
  set status = 'rejected', reason = 'replaced by batch ' || v_batch_id
  where id = any (v_old_ids);

  update public.schedule_import_batches
  set status = 'active'
  where id = v_batch_id;

  delete from public.room_schedule where batch_id = any (v_old_ids);

  return v_batch_id;
end;
$$;

create or replace function public.reject_schedule_batch(
  p_faculty_id text,
  p_row_count integer,
  p_reason text
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_batch_id bigint;
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a rejected batch needs a reason';
  end if;

  insert into public.schedule_import_batches (faculty_id, row_count, status, reason)
  values (p_faculty_id, greatest(coalesce(p_row_count, 0), 0), 'rejected', p_reason)
  returning id into v_batch_id;

  return v_batch_id;
end;
$$;

revoke execute on function public.activate_schedule_batch(text, jsonb) from public, anon, authenticated;
revoke execute on function public.reject_schedule_batch(text, integer, text) from public, anon, authenticated;
grant execute on function public.activate_schedule_batch(text, jsonb) to service_role;
grant execute on function public.reject_schedule_batch(text, integer, text) to service_role;
