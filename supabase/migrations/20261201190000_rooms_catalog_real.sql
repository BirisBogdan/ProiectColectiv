-- TODO-28: the real FMI room catalog. Rooms can now be in the database before anyone has
-- checked them on site, so what we do not know stays null instead of a guessed number.

-- Capacity unknown = null. The check stays: a known capacity is always > 0.
-- A "minimum capacity" filter (`capacity >= n`) never shows a room with an unknown capacity,
-- because `null >= n` is not true in SQL. Do not coalesce it to a number.
alter table public.rooms alter column capacity drop not null;

-- Floor unknown = null: the faculty's room legend does not give the floor of every room
-- (e.g. "gamma", "Chimie134"), and a guessed floor would put the room on the wrong plan.
alter table public.rooms alter column floor drop not null;

-- Who checked the room on site and when. Both or neither.
alter table public.rooms
  add column checked_on date,
  add column checked_by text,
  add constraint rooms_checked_together check ((checked_on is null) = (checked_by is null));

comment on column public.rooms.capacity is 'Seats; null = not checked yet. Never guessed.';
comment on column public.rooms.floor is '-1 = basement, 0 = ground floor; null = unknown.';
comment on column public.rooms.has_outlets is 'false also when not checked yet (see checked_on): a filter never promises outlets we have not seen.';
comment on column public.rooms.has_projector is 'false also when not checked yet (see checked_on).';
comment on column public.rooms.checked_on is 'Date the room was checked on site; null = data not checked.';

-- Pseudo-rooms in the FMI timetable that are not places: "Virtual" (online classes),
-- "Catedra" (the supervisor's office, wherever that is) and "neprecizat" (room not given).
-- They are excluded from the catalog and ignored at import (PSEUDO_ROOMS in
-- scripts/schedule-import/schedule_import/catalog.py): a study room app must never list them,
-- and their classes say nothing about any real room.
alter table public.rooms
  add constraint rooms_not_pseudo check (code not in ('Virtual', 'Catedra', 'neprecizat'));

-- Loads the catalog (scripts/schedule-import/catalog/*.csv) in one transaction:
--   - faculties and buildings: upsert by id;
--   - rooms: upsert by code. The id of an existing room never changes (room_schedule points
--     at it); a new room gets the id sent in p_rooms (with a suffix if another code has it).
--   - nothing is deleted: a room in the database but not in p_rooms is returned as 'missing'.
-- Returns one row per room that was 'inserted' or 'updated' (rows that did not change are not
-- returned, so a second identical call returns only the 'missing' ones) and per 'missing' room.
create or replace function public.upsert_room_catalog(
  p_faculties jsonb,
  p_buildings jsonb,
  p_rooms jsonb
)
returns table (kind text, code text)
language plpgsql
set search_path = ''
as $$
begin
  insert into public.faculties as f (id, name)
  select x.id, x.name
  from jsonb_to_recordset(p_faculties) as x (id text, name text)
  on conflict (id) do update
    set name = excluded.name
    where f.name is distinct from excluded.name;

  insert into public.buildings as b (id, name, faculty, address)
  select x.id, x.name, x.faculty, x.address
  from jsonb_to_recordset(p_buildings) as x (id text, name text, faculty text, address text)
  on conflict (id) do update
    set name = excluded.name, faculty = excluded.faculty, address = excluded.address
    where (b.name, b.faculty, b.address) is distinct from (excluded.name, excluded.faculty, excluded.address);

  return query
  with incoming as (
    -- A new room whose id is already taken by another code (the demo seed has "Gamma" as
    -- 'gamma', the timetable has "gamma") gets a suffix from its code instead of failing.
    select x.code, x.building_id, x.floor, x.capacity, x.has_outlets, x.has_projector,
      x.checked_on, x.checked_by,
      case
        when exists (select 1 from public.rooms t where t.id = x.id and t.code <> x.code)
          then x.id || '-' || substr(md5(x.code), 1, 6)
        else x.id
      end as id
    from jsonb_to_recordset(p_rooms) as x (
      id text, code text, building_id text, floor integer, capacity integer,
      has_outlets boolean, has_projector boolean, checked_on date, checked_by text
    )
  ),
  changed as (
    insert into public.rooms as r (
      id, code, building_id, floor, capacity, has_outlets, has_projector, checked_on, checked_by
    )
    select i.id, i.code, i.building_id, i.floor, i.capacity,
      coalesce(i.has_outlets, false), coalesce(i.has_projector, false), i.checked_on, i.checked_by
    from incoming i
    on conflict on constraint rooms_code_key do update
      set building_id = excluded.building_id,
        floor = excluded.floor,
        capacity = excluded.capacity,
        has_outlets = excluded.has_outlets,
        has_projector = excluded.has_projector,
        checked_on = excluded.checked_on,
        checked_by = excluded.checked_by
      where (r.building_id, r.floor, r.capacity, r.has_outlets, r.has_projector, r.checked_on, r.checked_by)
        is distinct from
        (excluded.building_id, excluded.floor, excluded.capacity, excluded.has_outlets,
         excluded.has_projector, excluded.checked_on, excluded.checked_by)
    returning r.code, (r.xmax = 0) as inserted
  )
  select case when c.inserted then 'inserted' else 'updated' end, c.code
  from changed c
  union all
  select 'missing', r.code
  from public.rooms r
  where r.code not in (select i.code from incoming i)
  order by 1, 2;
end;
$$;

-- Only the importer (service_role, or postgres locally) may load the catalog.
revoke execute on function public.upsert_room_catalog(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_room_catalog(jsonb, jsonb, jsonb) to service_role;
