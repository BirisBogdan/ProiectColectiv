-- TODO-28: pgTAP tests for the real room catalog (nullable capacity and floor, who checked the
-- room, pseudo-rooms) and for upsert_room_catalog.

begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- The catalog as catalog.py sends it: one new room, one seeded room moved to its real building.
create temporary table catalog_args (faculties jsonb, buildings jsonb, rooms jsonb) on commit drop;
insert into catalog_args values (
  '[{"id": "FMI", "name": "Facultatea de Matematică și Informatică"}]',
  '[{"id": "dimitrie-cantemir", "name": "Universitatea Dimitrie Cantemir", "faculty": "FMI", "address": "Str. Teodor Mihali 56"}]',
  '[{"id": "dc-401", "code": "DC401", "building_id": "dimitrie-cantemir", "floor": 4, "capacity": null,
     "has_outlets": false, "has_projector": false, "checked_on": null, "checked_by": null},
    {"id": "c-510", "code": "C510", "building_id": "fsega", "floor": 5, "capacity": 40,
     "has_outlets": true, "has_projector": true, "checked_on": "2026-12-01", "checked_by": "Diana"}]'
);
grant select on catalog_args to anon, authenticated;

-- 1-6: what the columns accept
select lives_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity) values ('t-null', 'fsega', 'TNULL', null, null)$$,
  'a room with unknown capacity and floor is accepted'
);

select throws_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity) values ('t-zero', 'fsega', 'TZERO', 1, 0)$$,
  '23514',
  null,
  'capacity = 0 is still rejected'
);

select throws_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity, checked_on) values ('t-half', 'fsega', 'THALF', 1, 10, '2026-12-01')$$,
  '23514',
  null,
  'checked_on without checked_by is rejected'
);

select throws_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity) values ('virtual', 'fsega', 'Virtual', null, null)$$,
  '23514',
  null,
  'the pseudo-room Virtual cannot be in the catalog'
);

select throws_ok(
  $$insert into public.rooms (id, building_id, code, floor, capacity) values ('catedra', 'fsega', 'Catedra', null, null)$$,
  '23514',
  null,
  'the pseudo-room Catedra cannot be in the catalog'
);

select results_eq(
  $$select code from public.rooms where code in ('TNULL', 'C510') and capacity >= 30 order by code$$,
  array['C510'],
  'a minimum capacity filter does not show a room with unknown capacity'
);

delete from public.rooms where id = 't-null';

-- 7-9: who may load the catalog
set local role anon;
select throws_ok(
  $$select * from public.upsert_room_catalog((select faculties from catalog_args), (select buildings from catalog_args), (select rooms from catalog_args))$$,
  '42501',
  null,
  'anon cannot load the catalog'
);

set local role authenticated;
select throws_ok(
  $$select * from public.upsert_room_catalog((select faculties from catalog_args), (select buildings from catalog_args), (select rooms from catalog_args))$$,
  '42501',
  null,
  'authenticated cannot load the catalog'
);

set local role postgres;
select ok(
  has_function_privilege('service_role', 'public.upsert_room_catalog(jsonb, jsonb, jsonb)', 'execute'),
  'service_role can load the catalog'
);

-- 10-16: the first load
create temporary table first_load on commit drop as
select * from public.upsert_room_catalog(
  (select faculties from catalog_args), (select buildings from catalog_args), (select rooms from catalog_args)
);

select results_eq(
  $$select kind, code from first_load where kind <> 'missing' order by kind, code$$,
  $$values ('inserted'::text, 'DC401'::text), ('updated', 'C510')$$,
  'first load: DC401 is new, C510 is updated'
);

select results_eq(
  $$select code from first_load where kind = 'missing' order by code$$,
  array['2/I', '5/I', 'A101', 'C512', 'Gamma', 'L001', 'S10', 'S12'],
  'rooms not in the catalog are reported as missing'
);

select results_eq(
  'select count(*)::int from public.rooms',
  array[10],
  'nothing is deleted: 9 seeded rooms + DC401'
);

select results_eq(
  $$select id, building_id, floor, capacity, checked_by from public.rooms where code = 'C510'$$,
  $$values ('c-510'::text, 'fsega'::text, 5, 40, 'Diana'::text)$$,
  'an existing room keeps its id and gets the catalog data'
);

select results_eq(
  $$select id, building_id, floor, capacity, has_outlets from public.rooms where code = 'DC401'$$,
  $$values ('dc-401'::text, 'dimitrie-cantemir'::text, 4, null::integer, false)$$,
  'a new room is inserted with an unknown capacity'
);

select results_eq(
  $$select address from public.buildings where id = 'dimitrie-cantemir'$$,
  array['Str. Teodor Mihali 56'],
  'a new building is inserted'
);

select results_eq(
  $$select count(*)::int from public.room_schedule where room_id = 'c-510'$$,
  array[4],
  'the timetable of an updated room is kept'
);

-- 17-19: the same load again changes nothing
create temporary table second_load on commit drop as
select * from public.upsert_room_catalog(
  (select faculties from catalog_args), (select buildings from catalog_args), (select rooms from catalog_args)
);

select is_empty(
  $$select * from second_load where kind <> 'missing'$$,
  'second identical load: nothing inserted or updated'
);

select results_eq(
  'select count(*)::int from public.rooms',
  array[10],
  'second identical load: no room is duplicated'
);

select results_eq(
  'select count(*)::int from public.buildings',
  array[3],
  'second identical load: no building is duplicated'
);

-- 20-22: a change in the CSV is an update, not a new row
create temporary table third_load on commit drop as
select * from public.upsert_room_catalog(
  '[]',
  '[]',
  jsonb_set((select rooms from catalog_args), '{0,capacity}', '28')
);

select results_eq(
  $$select kind, code from third_load where kind <> 'missing'$$,
  $$values ('updated'::text, 'DC401'::text)$$,
  'a changed capacity is reported as updated'
);

select results_eq(
  $$select id, capacity from public.rooms where code = 'DC401'$$,
  $$values ('dc-401'::text, 28)$$,
  'the change is saved and the id stays the same'
);

select throws_ok(
  $$select * from public.upsert_room_catalog('[]', '[]', '[{"id": "x-1", "code": "X1", "building_id": "nu-exista", "floor": 1}]')$$,
  '23503',
  null,
  'a room in an unknown building is rejected'
);

-- 23-24: the demo seed has "Gamma" with the id 'gamma'; the timetable says "gamma"
create temporary table gamma_load on commit drop as
select * from public.upsert_room_catalog(
  '[]', '[]',
  '[{"id": "gamma", "code": "gamma", "building_id": "fmi-central", "floor": null}]'
);

select results_eq(
  $$select kind from gamma_load where code = 'gamma'$$,
  array['inserted'],
  'a new code whose id is taken by another room is still inserted'
);

select results_eq(
  $$select id like 'gamma-%' and id <> 'gamma' from public.rooms where code = 'gamma'$$,
  array[true],
  'it gets a suffixed id and the old room keeps its own'
);

select * from finish();

rollback;
