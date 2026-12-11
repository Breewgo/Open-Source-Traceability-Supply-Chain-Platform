-- Traceability App schema (run once in the Supabase SQL editor)
-- Tables: companies, profiles, item_types, field_definitions, items

create extension if not exists "pgcrypto";

-- ---------- Tables ----------

create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- One row per login. id matches auth.users.id.
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  full_name text,
  role text not null check (role in ('admin', 'employee')),
  created_at timestamptz not null default now()
);

-- Admin-defined kinds of things: Field, Bin, Truck, Juice Batch...
-- child_type_id = the type of item that gets scanned INTO this one (e.g. Truck contains Bins).
create table item_types (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  child_type_id uuid references item_types(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);

-- The custom fields on each item type. These drive the generated forms.
create table field_definitions (
  id uuid primary key default gen_random_uuid(),
  item_type_id uuid not null references item_types(id) on delete cascade,
  key text not null,
  label text not null,
  field_type text not null check (field_type in ('text', 'number', 'date', 'select')),
  options jsonb not null default '[]'::jsonb,   -- choices for 'select'
  required boolean not null default false,
  is_public boolean not null default false,     -- shown to consumers?
  sort_order int not null default 0,
  unique (item_type_id, key)
);

-- Actual registered things. Field values live in data (keys = field_definitions.key).
-- id is generated on the device so offline submissions can't create duplicates.
create table items (
  id uuid primary key,
  company_id uuid not null references companies(id) on delete cascade,
  item_type_id uuid not null references item_types(id) on delete restrict,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (id, company_id)
);

-- One route item represents one shipment. Trips and stops retain the detailed itinerary.
create table route_sessions (
  id uuid primary key,
  company_id uuid not null references companies(id) on delete cascade,
  route_item_id uuid,
  created_by uuid not null references profiles(id),
  started_at timestamptz not null,
  finalized_at timestamptz,
  unique (id, company_id),
  constraint route_sessions_route_item_id_key unique (route_item_id),
  constraint route_sessions_route_item_company_fkey foreign key (route_item_id, company_id)
    references items(id, company_id) on delete restrict
);

create table trips (
  id uuid primary key,
  route_session_id uuid not null,
  company_id uuid not null references companies(id) on delete cascade,
  truck_item_id uuid not null,
  created_by uuid not null references profiles(id),
  started_at timestamptz not null,
  ended_at timestamptz,
  constraint trips_route_session_company_fkey
    foreign key (route_session_id, company_id)
    references route_sessions(id, company_id) on delete cascade,
  constraint trips_truck_item_company_fkey
    foreign key (truck_item_id, company_id)
    references items(id, company_id) on delete restrict
);

alter table trips add column if not exists route_session_id uuid;
insert into route_sessions (id, company_id, created_by, started_at, finalized_at)
select distinct on (route_session_id)
       route_session_id, company_id, created_by, started_at, now()
from trips
where route_session_id is not null
  and not exists (select 1 from route_sessions r where r.id = trips.route_session_id)
order by route_session_id, started_at;
update trips set route_session_id = id where route_session_id is null;
insert into route_sessions (id, company_id, created_by, started_at)
select t.route_session_id, t.company_id, t.created_by, t.started_at
from trips t
where not exists (select 1 from route_sessions r where r.id = t.route_session_id);
alter table trips alter column route_session_id set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass
      and conname = 'trips_route_session_company_fkey'
  ) then
    alter table trips add constraint trips_route_session_company_fkey
      foreign key (route_session_id, company_id)
      references route_sessions(id, company_id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass
      and conname = 'trips_truck_item_company_fkey'
  ) then
    alter table trips add constraint trips_truck_item_company_fkey
      foreign key (truck_item_id, company_id)
      references items(id, company_id) on delete restrict;
  end if;
end $$;

create table trip_stops (
  id uuid primary key,
  trip_id uuid not null references trips(id) on delete cascade,
  stop_order int not null check (stop_order > 0),
  label text not null,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  recorded_at timestamptz not null,
  created_by uuid not null references profiles(id),
  unique (trip_id, stop_order)
);

alter table trip_stops add column if not exists latitude double precision check (latitude between -90 and 90);
alter table trip_stops add column if not exists longitude double precision check (longitude between -180 and 180);
alter table trip_stops alter column latitude drop not null;
alter table trip_stops alter column longitude drop not null;


create index on item_types (company_id);
create index on field_definitions (item_type_id, sort_order);
create index on items (company_id, item_type_id);
create index on trips (company_id, started_at desc);
create index if not exists trips_route_session_id_idx on trips (route_session_id);
create index if not exists route_sessions_company_finalized_idx
  on route_sessions (company_id, finalized_at desc);
create index on trip_stops (trip_id, stop_order);

-- ---------- Helper functions (used by RLS) ----------
-- security definer so they can read profiles without recursing through RLS.

create or replace function public.my_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin')
$$;

-- ---------- Row Level Security ----------

alter table companies         enable row level security;
alter table profiles          enable row level security;
alter table item_types        enable row level security;
alter table field_definitions enable row level security;
alter table items             enable row level security;

-- companies: see your own
create policy "read own company" on companies
  for select to authenticated using (id = my_company_id());

-- profiles: see coworkers; only admins change them
create policy "read company profiles" on profiles
  for select to authenticated using (company_id = my_company_id());
create policy "admins manage profiles" on profiles
  for all to authenticated
  using (is_admin() and company_id = my_company_id())
  with check (is_admin() and company_id = my_company_id());

-- item_types: everyone in the company reads; admins write
create policy "read item types" on item_types
  for select to authenticated using (company_id = my_company_id());
create policy "admins write item types" on item_types
  for all to authenticated
  using (is_admin() and company_id = my_company_id())
  with check (is_admin() and company_id = my_company_id());

-- field_definitions: scoped through their item type
create policy "read field definitions" on field_definitions
  for select to authenticated using (
    exists (select 1 from item_types t
            where t.id = item_type_id and t.company_id = my_company_id()));
create policy "admins write field definitions" on field_definitions
  for all to authenticated
  using (is_admin() and exists (select 1 from item_types t
            where t.id = item_type_id and t.company_id = my_company_id()))
  with check (is_admin() and exists (select 1 from item_types t
            where t.id = item_type_id and t.company_id = my_company_id()));

-- items: anyone in the company reads and creates; only creator or admin edits/deletes
create policy "read items" on items
  for select to authenticated using (company_id = my_company_id());
create policy "create items" on items
  for insert to authenticated
  with check (company_id = my_company_id() and created_by = auth.uid());
create policy "edit own items or admin" on items
  for update to authenticated
  using (company_id = my_company_id() and (created_by = auth.uid() or is_admin()));
create policy "admins delete items" on items
  for delete to authenticated
  using (company_id = my_company_id() and is_admin());

alter table trips enable row level security;
alter table trip_stops enable row level security;
alter table route_sessions enable row level security;

create policy "read company route sessions" on route_sessions
  for select to authenticated using (company_id = my_company_id());
create policy "create company route sessions" on route_sessions
  for insert to authenticated
  with check (
    company_id = my_company_id()
    and created_by = auth.uid()
    and route_item_id is not null
    and exists (
      select 1
      from items i
      join item_types route_type on route_type.id = i.item_type_id
      join item_types truck_type on truck_type.id = route_type.child_type_id
      where i.id = route_sessions.route_item_id
        and i.company_id = route_sessions.company_id
        and lower(btrim(route_type.name)) = 'route'
        and lower(btrim(truck_type.name)) = 'truck'
    )
  );

create policy "finalize company route sessions" on route_sessions
  for update to authenticated
  using (company_id = my_company_id() and finalized_at is null)
  with check (
    company_id = my_company_id()
    and finalized_at is not null
    and exists (
      select 1
      from items i
      join item_types route_type on route_type.id = i.item_type_id
      join item_types truck_type on truck_type.id = route_type.child_type_id
      where i.id = route_sessions.route_item_id
        and i.company_id = route_sessions.company_id
        and lower(btrim(route_type.name)) = 'route'
        and lower(btrim(truck_type.name)) = 'truck'
    )
  );

create policy "read company trips" on trips
  for select to authenticated using (company_id = my_company_id());
create policy "create company trips" on trips
  for insert to authenticated
  with check (
    company_id = my_company_id()
    and created_by = auth.uid()
    and exists (
      select 1 from route_sessions r
      where r.id = trips.route_session_id and r.company_id = trips.company_id
    )
    and exists (
      select 1 from items i join item_types t on t.id = i.item_type_id
      where i.id = truck_item_id
        and i.company_id = my_company_id()
        and lower(btrim(t.name)) = 'truck'
    )
  );

create policy "read company trip stops" on trip_stops
  for select to authenticated using (
    exists (select 1 from trips t where t.id = trip_id and t.company_id = my_company_id())
  );
create policy "create company trip stops" on trip_stops
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and exists (select 1 from trips t where t.id = trip_id and t.company_id = my_company_id())
  );

-- =====================================================================
-- Lab 4.1 walking skeleton: scans + public trace
-- Already ran the demo schema on your project? Run only from here down.
-- =====================================================================

-- One row per QR scan of an item. id is generated on the device when the
-- employee scans, so re-sending the same queued scan can never add a second row.
create table scans (
  id          uuid primary key,
  company_id  uuid not null references companies(id) on delete cascade,
  item_id     uuid not null references items(id) on delete cascade,
  trip_stop_id uuid references trip_stops(id) on delete set null,
  scanned_by  uuid not null references profiles(id),
  scanned_at  timestamptz not null,                -- device clock: when the QR was scanned
  received_at timestamptz not null default now()   -- server clock: when it synced
);

-- Backfill the trip-stop link for databases that created scans before trips.
alter table scans
  add column if not exists trip_stop_id uuid references trip_stops(id) on delete set null;
create index if not exists scans_trip_stop_id_idx on scans (trip_stop_id);
notify pgrst, 'reload schema';

create index on scans (company_id, received_at desc);
create index on scans (item_id, scanned_at desc);

alter table scans enable row level security;

-- Coworkers can read their company's scans.
create policy "read scans" on scans
  for select to authenticated using (company_id = my_company_id());

-- You can only record your own scans, of your own company's items.
create policy "create own scans" on scans
  for insert to authenticated
  with check (
    company_id = my_company_id()
    and scanned_by = auth.uid()
    and exists (select 1 from items i where i.id = item_id and i.company_id = my_company_id())
    and (
      trip_stop_id is null
      or exists (
        select 1 from trip_stops s join trips t on t.id = s.trip_id
        where s.id = trip_stop_id and t.company_id = my_company_id()
      )
    )
  );
-- No update or delete policies: scans are append-only.

-- Admin dashboard listens for new rows.
alter publication supabase_realtime add table scans;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'route_sessions'
  ) then
    alter publication supabase_realtime add table route_sessions;
  end if;
end $$;

-- Public, no-login view of one item for the consumer page (/trace/[itemId]).
-- security definer so anon can call it without any table access. It returns only
-- fields marked is_public, the company name, and scan times (no employee names).
-- Returns null when the item doesn't exist.
create or replace function public.trace_item(p_item_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id',         i.id,
    'item_type',  t.name,
    'company',    c.name,
    'created_at', i.created_at,
    'details', coalesce((
      select jsonb_agg(jsonb_build_object('label', f.label, 'value', i.data -> f.key) order by f.sort_order)
      from field_definitions f
      where f.item_type_id = i.item_type_id and f.is_public and i.data ? f.key
    ), '[]'::jsonb),
    'scans', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'scanned_at', s.scanned_at) order by s.scanned_at desc)
      from (select id, scanned_at from scans where item_id = i.id order by scanned_at desc limit 100) s
    ), '[]'::jsonb)
  )
  from items i
  join item_types t on t.id = i.item_type_id
  join companies c on c.id = i.company_id
  where i.id = p_item_id
$$;

revoke all on function public.trace_item(uuid) from public;
grant execute on function public.trace_item(uuid) to anon, authenticated;

-- Server-side trace-map lookup; keep truck addresses out of anonymous RPC results.
drop function if exists public.trace_stops(uuid);
create function public.trace_stops(p_item_id uuid)
returns table (trip_id uuid, trip_started_at timestamptz, truck_item_id uuid,
               id uuid, label text, latitude double precision,
               longitude double precision, recorded_at timestamptz)
language sql stable security definer set search_path = public as $$
  with latest_route as (
    select r.id as route_session_id
    from scans sc
    join trip_stops s on s.id = sc.trip_stop_id
    join trips t on t.id = s.trip_id
    join route_sessions r on r.id = t.route_session_id and r.company_id = t.company_id
    where sc.item_id = p_item_id
      and sc.company_id = r.company_id
      and r.finalized_at is not null
    order by r.finalized_at desc, r.id desc
    limit 1
  ),
  route_stops as (
    select distinct on (s.id)
           t.id as trip_id, t.started_at as trip_started_at, t.truck_item_id,
           s.id, s.label, s.latitude, s.longitude, s.recorded_at
    from scans sc
    join trip_stops s on s.id = sc.trip_stop_id
    join trips t on t.id = s.trip_id
    join route_sessions r on r.id = t.route_session_id and r.company_id = t.company_id
    where r.finalized_at is not null
      and r.id = (select route_session_id from latest_route)
      and sc.item_id = p_item_id
      and sc.company_id = r.company_id
    order by s.id
  )
  select trip_id, trip_started_at, truck_item_id, id, label,
         latitude, longitude, recorded_at
  from route_stops
  order by recorded_at, trip_id
$$;

revoke all on function public.trace_stops(uuid) from public, anon, authenticated;
grant execute on function public.trace_stops(uuid) to service_role;

-- Public Route QR details. Return only recorded stop and display-label data for
-- finalized Route items; never expose drafts or complete item field payloads.
drop function if exists public.trace_route_item_stops(uuid);

create function public.trace_route_item_stops(p_route_item_id uuid)
returns table (
  trip_id uuid,
  id uuid,
  label text,
  latitude double precision,
  longitude double precision,
  recorded_at timestamptz,
  finalized_at timestamptz,
  scans jsonb
)
language sql stable security definer set search_path = public as $$
  with shipment as (
    select r.id, r.finalized_at, r.company_id
    from route_sessions r
    join items route_item on route_item.id = r.route_item_id and route_item.company_id = r.company_id
    join item_types route_type on route_type.id = route_item.item_type_id
    where r.route_item_id = p_route_item_id
      and r.finalized_at is not null
      and lower(btrim(route_type.name)) = 'route'
    order by r.finalized_at desc, r.id desc
    limit 1
  )
  select
    t.id as trip_id,
    s.id,
    s.label,
    s.latitude,
    s.longitude,
    s.recorded_at,
    shipment.finalized_at,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', sc.id,
          'label', coalesce(
            nullif(btrim(scanned_item.data ->> 'name'), ''),
            nullif(btrim(scanned_item.data ->> 'bin_name'), ''),
            nullif(btrim(scanned_item.data ->> 'truck_name'), ''),
            nullif(btrim(scanned_item.data ->> 'location'), ''),
            nullif(btrim(scanned_item.data ->> 'location_name'), ''),
            nullif(btrim(scanned_item.data ->> 'Name'), ''),
            nullif(btrim(scanned_item.data ->> 'Bin Name'), ''),
            nullif(btrim(scanned_item.data ->> 'Location Name'), ''),
            scanned_type.name,
            'Item'
          ),
          'scanned_at', sc.scanned_at
        ) order by sc.scanned_at
      )
      from scans sc
      join items scanned_item on scanned_item.id = sc.item_id
      join item_types scanned_type on scanned_type.id = scanned_item.item_type_id
      where sc.trip_stop_id = s.id
        and sc.company_id = shipment.company_id
        and scanned_item.company_id = shipment.company_id
    ), '[]'::jsonb) as scans
  from shipment
  join trips t on t.route_session_id = shipment.id and t.company_id = shipment.company_id
  join trip_stops s on s.trip_id = t.id
  order by t.started_at, s.stop_order
$$;

revoke all on function public.trace_route_item_stops(uuid) from public, anon, authenticated;
grant execute on function public.trace_route_item_stops(uuid) to service_role;

-- ============================================================================
-- Form builder (Sprint 2). Safe to run again on an existing project.
-- ============================================================================

-- Item type names are unique per company ignoring capitals ("Bin" and "bin"),
-- enforced here so two admins saving at once can't both get through.
create unique index if not exists item_types_company_name_ci on item_types (company_id, lower(name));

-- Field keys are where values live in items.data: lowercase letters, digits and
-- underscores, and never "constructor" (it collides with a built-in on every
-- JavaScript object, so a field with that key would break the forms).
alter table field_definitions drop constraint if exists field_definitions_key_format;
alter table field_definitions add constraint field_definitions_key_format
  check (key ~ '^[a-z][a-z0-9_]{0,39}$' and key <> 'constructor');

-- Saves an item type and all its fields in one transaction: either everything is
-- saved or nothing is. The app makes the ids, so calling it again with the same
-- ids (say, after a lost reply) gives the same result instead of a duplicate.
-- Fields left out are deleted; a saved field's key and type never change.
-- security invoker: it runs as the caller, so the "admins write" RLS policies apply.
create or replace function public.save_item_type(
  p_id uuid,
  p_company_id uuid,
  p_name text,
  p_child_type_id uuid,
  p_fields jsonb
) returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into item_types (id, company_id, name, child_type_id)
  values (p_id, p_company_id, btrim(p_name), p_child_type_id)
  on conflict (id) do update set name = excluded.name, child_type_id = excluded.child_type_id;

  delete from field_definitions
  where item_type_id = p_id
    and id not in (select (f ->> 'id')::uuid from jsonb_array_elements(p_fields) f);

  insert into field_definitions (id, item_type_id, key, label, field_type, options, required, is_public, sort_order)
  select (f ->> 'id')::uuid, p_id, f ->> 'key', btrim(f ->> 'label'), f ->> 'field_type',
         coalesce(f -> 'options', '[]'::jsonb), coalesce((f ->> 'required')::boolean, false),
         coalesce((f ->> 'is_public')::boolean, false), (n - 1)::int
  from jsonb_array_elements(p_fields) with ordinality as t(f, n)
  on conflict (id) do update
    set label = excluded.label, options = excluded.options, required = excluded.required,
        is_public = excluded.is_public, sort_order = excluded.sort_order
    where field_definitions.item_type_id = p_id;
end;
$$;

revoke all on function public.save_item_type(uuid, uuid, text, uuid, jsonb) from public;
grant execute on function public.save_item_type(uuid, uuid, text, uuid, jsonb) to authenticated;

-- ============================================================================
-- Address fields. Run this section before deploying Address field support.
-- Address values are stored as JSON objects in the existing items.data column.
-- ============================================================================
begin;

alter table public.field_definitions drop constraint if exists field_definitions_field_type_check;
alter table public.field_definitions add constraint field_definitions_field_type_check
  check (field_type in ('text', 'number', 'date', 'select', 'address'));

commit;

-- ============================================================================
-- Item linking (System Design 3.1A). Run this entire section ONCE on existing DBs.
-- ERD Link / LinkItem / Location use the project's lowercase plural table names.
-- The only extra column is locations.company_id for the existing tenancy model.
-- TIMESTAMPTZ preserves instants across offline devices in different time zones.
-- ============================================================================

begin;

create table locations (
  location_id uuid primary key,
  company_id uuid not null references companies(id) on delete restrict,
  name varchar(128) not null check (length(btrim(name)) > 0),
  location_type varchar(32),
  address varchar(255)
);

create table links (
  link_id uuid primary key, -- generated on the device, reused on retry
  parent_item_id uuid not null references items(id) on delete restrict,
  linked_by uuid not null references profiles(id) on delete restrict,
  location_id uuid references locations(location_id) on delete restrict,
  child_count int not null check (child_count > 0),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  linked_at timestamptz not null, -- device clock: when the event happened
  synced_at timestamptz not null default now() -- server clock: first successful save
);

create table link_items (
  link_id uuid not null references links(link_id) on delete cascade,
  child_item_id uuid not null references items(id) on delete restrict,
  primary key (link_id, child_item_id)
);

create index on locations (company_id, name);
create index on links (parent_item_id, linked_at desc, link_id);
create index on links (linked_by);
create index on links (location_id);
create index on link_items (child_item_id, link_id);

alter table locations enable row level security;
alter table links enable row level security;
alter table link_items enable row level security;

create policy "read company locations" on locations
  for select to authenticated using (company_id = my_company_id());
create policy "read company links" on links
  for select to authenticated using (
    exists (select 1 from items i where i.id = parent_item_id and i.company_id = my_company_id()));
create policy "read company link items" on link_items
  for select to authenticated using (exists (select 1 from links l where l.link_id = link_items.link_id));

-- Writes only go through the checked, transactional functions below. In
-- particular, a caller cannot change child_count, forge linked_by, or sync time.
revoke all on locations, links, link_items from public, anon, authenticated;
grant select on locations, links, link_items to authenticated;

create or replace function public.get_link(p_link_id uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(l) || jsonb_build_object('child_item_ids', (
    select jsonb_agg(li.child_item_id order by li.child_item_id)
    from public.link_items li where li.link_id = l.link_id
  )) from public.links l where l.link_id = p_link_id
$$;

create or replace function public.get_item_links(p_item_id uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.get_link(l.link_id) order by l.linked_at desc, l.link_id), '[]'::jsonb)
  from public.links l
  where l.parent_item_id = p_item_id or exists (
    select 1 from public.link_items li where li.link_id = l.link_id and li.child_item_id = p_item_id)
$$;

-- Locations may be registered before they are used by a link. Repeating a save
-- with the same id/payload is safe; reusing an id for different data is rejected.
create or replace function public.create_location(
  p_location_id uuid, p_name text, p_location_type text, p_address text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_location public.locations%rowtype;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in with an active company account.' using errcode = '42501';
  end if;
  insert into public.locations (location_id, company_id, name, location_type, address)
  values (p_location_id, v_company, btrim(p_name), p_location_type, p_address)
  on conflict (location_id) do nothing;
  select * into strict v_location from public.locations where location_id = p_location_id;
  if v_location.company_id <> v_company then
    raise exception 'This location is not available to your company.' using errcode = '42501';
  end if;
  if v_location.name is distinct from btrim(p_name)
     or v_location.location_type is distinct from p_location_type
     or v_location.address is distinct from p_address then
    raise exception 'This location id was already used for different data.' using errcode = '23505';
  end if;
  return to_jsonb(v_location) - 'company_id';
end;
$$;

-- One event plus all its children, committed together. The actor and sync time
-- come from the server. JSON carries UUIDs so the API accepts a normal JS array.
create or replace function public.create_link(
  p_link_id uuid, p_parent_item_id uuid, p_child_item_ids jsonb,
  p_location_id uuid, p_details jsonb, p_linked_at timestamptz
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_children uuid[];
  v_existing public.links%rowtype;
  v_saved_children uuid[];
  v_child_type uuid;
  v_parent_type uuid;
  v_conflict record;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in with an active company account.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_child_item_ids) is distinct from 'array' then
    raise exception 'Child item ids must be an array.' using errcode = '22023';
  end if;
  select array_agg(value::uuid order by value::uuid) into v_children
  from jsonb_array_elements_text(p_child_item_ids);
  if coalesce(cardinality(v_children), 0) = 0 or array_position(v_children, null) is not null then
    raise exception 'Select at least one child item.' using errcode = '22023';
  end if;
  if cardinality(v_children) <> (select count(distinct id) from unnest(v_children) as c(id)) then
    raise exception 'A child item can appear only once in a link.' using errcode = '22023';
  end if;
  if p_parent_item_id = any(v_children) then
    raise exception 'An item cannot be linked to itself.' using errcode = '22023';
  end if;

  -- Serialize graph changes within a company so simultaneous submissions cannot
  -- each pass the cycle check before either one has saved its edges.
  perform 1 from public.companies where id = v_company for update;
  select * into v_existing from public.links where link_id = p_link_id;
  if found then
    if v_existing.linked_by <> auth.uid() or not exists (
      select 1 from public.items where id = v_existing.parent_item_id and company_id = v_company
    ) then
      raise exception 'This link is not available to your account.' using errcode = '42501';
    end if;
    select array_agg(child_item_id order by child_item_id) into v_saved_children
    from public.link_items where link_id = p_link_id;
    if v_existing.parent_item_id is distinct from p_parent_item_id
       or v_existing.location_id is distinct from p_location_id
       or v_existing.details is distinct from p_details
       or v_existing.linked_at is distinct from p_linked_at
       or v_saved_children is distinct from v_children then
      raise exception 'This link id was already used for different data.' using errcode = '23505';
    end if;
    return public.get_link(p_link_id);
  end if;

  -- Hold referenced items while checking their company and configured hierarchy.
  perform 1 from public.items where company_id = v_company and (id = p_parent_item_id or id = any(v_children))
  order by id for share;
  select t.child_type_id, t.id into v_child_type, v_parent_type
  from public.items i join public.item_types t on t.id = i.item_type_id
  where i.id = p_parent_item_id and i.company_id = v_company and t.company_id = v_company;
  if not found then
    raise exception 'The parent item is not available to your company.' using errcode = '42501';
  end if;
  if v_child_type is null then
    raise exception 'The parent item type does not accept child items.' using errcode = '22023';
  end if;
  if (select count(*) from public.items where id = any(v_children) and company_id = v_company)
     <> cardinality(v_children) then
    raise exception 'All child items must belong to your company.' using errcode = '42501';
  end if;
  if exists (select 1 from public.items where id = any(v_children) and item_type_id <> v_child_type) then
    raise exception 'A child item has the wrong type for this parent.' using errcode = '22023';
  end if;
  if p_location_id is not null and not exists (
    select 1 from public.locations where location_id = p_location_id and company_id = v_company
  ) then
    raise exception 'The location is not available to your company.' using errcode = '42501';
  end if;
  -- The company lock above makes this check see the previous submitter's save
  -- before another assignment can be inserted. A Field and a Truck may both
  -- contain a Bin; two different Trucks may not. Same-event retries return above.
  select c.id as child_id, ct.name as child_type, p.id as parent_id, pt.name as parent_type
  into v_conflict
  from public.link_items li
  join public.links l on l.link_id = li.link_id
  join public.items p on p.id = l.parent_item_id
  join public.item_types pt on pt.id = p.item_type_id
  join public.items c on c.id = li.child_item_id
  join public.item_types ct on ct.id = c.item_type_id
  where li.child_item_id = any(v_children) and p.company_id = v_company
    and p.item_type_id = v_parent_type and p.id <> p_parent_item_id
  order by li.child_item_id, l.linked_at, l.link_id
  limit 1;
  if found then
    raise exception '% % is already linked to % %.',
      v_conflict.child_type, v_conflict.child_id, v_conflict.parent_type, v_conflict.parent_id
      using errcode = '23505';
  end if;
  if exists (
    with recursive descendants(item_id) as (
      select unnest(v_children)
      union
      select li.child_item_id from descendants d
      join public.links l on l.parent_item_id = d.item_id
      join public.link_items li on li.link_id = l.link_id
    ) select 1 from descendants where item_id = p_parent_item_id
  ) then
    raise exception 'This link would create a cycle.' using errcode = '22023';
  end if;

  insert into public.links (link_id, parent_item_id, linked_by, location_id, child_count, details, linked_at)
  values (p_link_id, p_parent_item_id, auth.uid(), p_location_id, cardinality(v_children), p_details, p_linked_at);
  insert into public.link_items (link_id, child_item_id)
  select p_link_id, id from unnest(v_children) as c(id);
  return public.get_link(p_link_id);
end;
$$;

-- Do not expose these functions to anonymous visitors; private linking details
-- are not part of the existing public trace_item() response.
revoke all on function public.get_link(uuid) from public, anon;
revoke all on function public.get_item_links(uuid) from public, anon;
revoke all on function public.create_location(uuid, text, text, text) from public, anon;
revoke all on function public.create_link(uuid, uuid, jsonb, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.get_link(uuid), public.get_item_links(uuid) to authenticated;
grant execute on function public.create_location(uuid, text, text, text) to authenticated;
grant execute on function public.create_link(uuid, uuid, jsonb, uuid, jsonb, timestamptz) to authenticated;

commit;

-- ============================================================================
-- Admin Trace Data. Run this entire section ONCE after Item linking on existing DBs.
-- TraceType is a small extension to 3.1A: Link/LinkItem/Location retain their roles.
-- ============================================================================

begin;

create table trace_types (
  id uuid primary key,
  company_id uuid not null references companies(id) on delete restrict,
  name varchar(64) not null check (length(btrim(name)) > 0 and name = btrim(name)),
  parent_type_id uuid not null references item_types(id) on delete restrict
);
create unique index trace_types_company_name on trace_types (company_id, lower(name));
alter table links add column trace_type_id uuid references trace_types(id) on delete restrict;
create index on links (trace_type_id);

alter table trace_types enable row level security;
create policy "read company trace types" on trace_types
  for select to authenticated using (company_id = my_company_id());
revoke all on trace_types from public, anon, authenticated;
grant select on trace_types to authenticated;

create or replace function public.create_trace_type(p_id uuid, p_name text, p_parent_type_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_type public.trace_types%rowtype;
begin
  if v_company is null or not public.is_admin() then
    raise exception 'Only active company admins can manage trace types.' using errcode = '42501';
  end if;
  perform 1 from public.companies where id = v_company for update;
  if p_name is null or length(btrim(p_name)) not between 1 and 64 then
    raise exception 'Give the trace a name of 1 to 64 characters.' using errcode = '22023';
  end if;
  perform 1 from public.item_types t join public.item_types c on c.id = t.child_type_id
  where t.id = p_parent_type_id and t.company_id = v_company and c.company_id = v_company
  for share of t, c;
  if not found then
    raise exception 'Choose a company item type that accepts child items.' using errcode = '22023';
  end if;
  insert into public.trace_types (id, company_id, name, parent_type_id)
  values (p_id, v_company, btrim(p_name), p_parent_type_id) on conflict (id) do nothing;
  select * into strict v_type from public.trace_types where id = p_id;
  if v_type.company_id <> v_company then
    raise exception 'This trace type is not available to your company.' using errcode = '42501';
  end if;
  if v_type.name is distinct from btrim(p_name) or v_type.parent_type_id is distinct from p_parent_type_id then
    raise exception 'This trace type id was already used for different data.' using errcode = '23505';
  end if;
  return to_jsonb(v_type) - 'company_id';
end;
$$;

create or replace function public.remove_trace_type(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_company uuid := public.my_company_id();
begin
  if v_company is null or not public.is_admin() then
    raise exception 'Only active company admins can manage trace types.' using errcode = '42501';
  end if;
  -- Same lock order as create_trace_link: removal cannot race the first instance.
  perform 1 from public.companies where id = v_company for update;
  perform 1 from public.trace_types where id = p_id and company_id = v_company for update;
  if not found then
    raise exception 'This trace type is not available to your company.' using errcode = '42501';
  end if;
  if exists (select 1 from public.links where trace_type_id = p_id) then
    raise exception 'This trace has instances and cannot be removed.' using errcode = '23503';
  end if;
  delete from public.trace_types where id = p_id;
end;
$$;

create or replace function public.create_trace_link(
  p_trace_type_id uuid, p_link_id uuid, p_parent_item_id uuid, p_child_item_ids jsonb,
  p_location_id uuid, p_details jsonb, p_linked_at timestamptz
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_existing public.links%rowtype;
  v_parent_type uuid;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in with an active company account.' using errcode = '42501';
  end if;
  perform 1 from public.companies where id = v_company for update;
  select * into v_existing from public.links where link_id = p_link_id;
  if found then
    if v_existing.linked_by <> auth.uid() or not exists (
      select 1 from public.items where id = v_existing.parent_item_id and company_id = v_company
    ) then
      raise exception 'This link is not available to your account.' using errcode = '42501';
    end if;
    if v_existing.trace_type_id is distinct from p_trace_type_id then
      raise exception 'This link id was already used for a different trace type.' using errcode = '23505';
    end if;
  else
    select parent_type_id into v_parent_type from public.trace_types
    where id = p_trace_type_id and company_id = v_company for share;
    if not found then
      raise exception 'This trace type is not available to your company.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.items where id = p_parent_item_id
                   and company_id = v_company and item_type_id = v_parent_type) then
      raise exception 'Choose a parent item of the trace configured type.' using errcode = '22023';
    end if;
  end if;
  perform public.create_link(p_link_id, p_parent_item_id, p_child_item_ids, p_location_id, p_details, p_linked_at);
  update public.links set trace_type_id = p_trace_type_id where link_id = p_link_id;
  return public.get_link(p_link_id);
end;
$$;

create or replace function public.list_trace_types()
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(row order by row->>'name', row->>'id'), '[]'::jsonb) from (
    select jsonb_build_object('id', t.id, 'name', t.name, 'parent_type_id', t.parent_type_id,
      'parent_name', p.name, 'child_type_id', p.child_type_id, 'child_name', c.name,
      'instance_count', (select count(*) from public.links l where l.trace_type_id = t.id)) as row
    from public.trace_types t join public.item_types p on p.id = t.parent_type_id
    left join public.item_types c on c.id = p.child_type_id
  ) types
$$;

-- UUID keyset pagination avoids silently dropping events at PostgREST's row cap.
-- Each page includes all children; the client sorts the completed list by event time.
create or replace function public.list_trace_data(p_after uuid default null, p_limit int default 200)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(row order by row->>'link_id'), '[]'::jsonb) from (
    select public.get_link(l.link_id) || jsonb_build_object(
      'parent', jsonb_build_object('id', i.id, 'type_name', t.name),
      'children', (select jsonb_agg(jsonb_build_object('id', c.id, 'type_name', ct.name) order by c.id)
        from public.link_items li join public.items c on c.id = li.child_item_id
        join public.item_types ct on ct.id = c.item_type_id where li.link_id = l.link_id),
      'actor_name', coalesce(p.full_name, 'Former team member'), 'location_name', loc.name) as row
    from public.links l join public.items i on i.id = l.parent_item_id
    join public.item_types t on t.id = i.item_type_id
    left join public.profiles p on p.id = l.linked_by
    left join public.locations loc on loc.location_id = l.location_id
    where p_after is null or l.link_id > p_after
    order by l.link_id limit greatest(1, least(coalesce(p_limit, 200), 500))
  ) events
$$;

revoke all on function public.create_trace_type(uuid, text, uuid), public.remove_trace_type(uuid),
  public.create_trace_link(uuid, uuid, uuid, jsonb, uuid, jsonb, timestamptz),
  public.list_trace_types(), public.list_trace_data(uuid, int) from public, anon;
grant execute on function public.create_trace_type(uuid, text, uuid), public.remove_trace_type(uuid),
  public.create_trace_link(uuid, uuid, uuid, jsonb, uuid, jsonb, timestamptz),
  public.list_trace_types(), public.list_trace_data(uuid, int) to authenticated;

alter publication supabase_realtime add table links, trace_types;

commit;

-- ============================================================================
-- Offline link sync. Run this section after Admin Trace Data on existing DBs.
-- The expected identity travels with the device queue; a session change must
-- never upload the previous employee's inputs under a different actor.
-- ============================================================================

create or replace function public.sync_trace_link(
  p_expected_user_id uuid, p_expected_company_id uuid, p_trace_type_id uuid,
  p_link_id uuid, p_parent_item_id uuid, p_child_item_ids jsonb,
  p_location_id uuid, p_details jsonb, p_linked_at timestamptz
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_user_id
     or public.my_company_id() is null or public.my_company_id() is distinct from p_expected_company_id then
    raise exception 'Sign in with the company account that captured this batch.' using errcode = '42501';
  end if;
  return public.create_trace_link(p_trace_type_id, p_link_id, p_parent_item_id, p_child_item_ids,
    p_location_id, p_details, p_linked_at);
end;
$$;
revoke all on function public.sync_trace_link(uuid, uuid, uuid, uuid, uuid, jsonb, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.sync_trace_link(uuid, uuid, uuid, uuid, uuid, jsonb, uuid, jsonb, timestamptz) to authenticated;

-- ============================================================================
-- Trace Instance Deletion. Run this section after Offline link sync.
-- ============================================================================

begin;

-- Keep the deleted ID independent of its trace type and registered objects.
create table public.deleted_trace_instances (
  link_id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade
);
alter table public.deleted_trace_instances enable row level security;
revoke all on public.deleted_trace_instances from public, anon, authenticated;

create or replace function public.reject_deleted_trace_instance()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_company uuid;
begin
  select company_id into v_company from public.deleted_trace_instances where link_id = new.link_id;
  if found then
    if v_company is distinct from public.my_company_id() then
      raise exception 'This link is not available to your account.' using errcode = '42501';
    end if;
    raise exception 'This trace instance was deleted and cannot be submitted again.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_deleted_trace_instance() from public, anon, authenticated;
create trigger reject_deleted_trace_instance before insert on public.links
  for each row execute function public.reject_deleted_trace_instance();

create or replace function public.delete_trace_instance(p_link_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_company uuid := public.my_company_id();
begin
  if v_company is null or not public.is_admin() then
    raise exception 'Only active company admins can delete trace instances.' using errcode = '42501';
  end if;
  -- Link creation, offline retries and trace type removal take this same lock.
  perform 1 from public.companies where id = v_company for update;
  delete from public.links l using public.items i
  where l.link_id = p_link_id and i.id = l.parent_item_id and i.company_id = v_company;
  if found then
    insert into public.deleted_trace_instances (link_id, company_id) values (p_link_id, v_company);
  elsif not exists (select 1 from public.deleted_trace_instances where link_id = p_link_id and company_id = v_company) then
    raise exception 'This trace instance is not available to your company.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.delete_trace_instance(uuid) from public, anon;
grant execute on function public.delete_trace_instance(uuid) to authenticated;

commit;

-- ============================================================================
-- Trace Instance Editing. Run after Trace Instance Deletion on existing DBs.
-- Keep the original submission in links.details for device retries.
-- ============================================================================
begin;

do $$
begin
  if to_regprocedure('public.update_trace_instance(uuid,jsonb,uuid,jsonb,uuid,jsonb)') is null
     and exists (select 1 from public.links where details ? '_trace_original_submission') then
    raise exception 'Existing trace details use the reserved key _trace_original_submission.';
  end if;
end;
$$;

create or replace function public.get_link(p_link_id uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(l) || jsonb_build_object(
    'details', l.details - '_trace_original_submission',
    'child_item_ids', (select jsonb_agg(li.child_item_id order by li.child_item_id)
      from public.link_items li where li.link_id = l.link_id))
  from public.links l where l.link_id = p_link_id
$$;

create or replace function public.trace_child_ids(p_ids jsonb)
returns uuid[] language plpgsql immutable set search_path = public, pg_temp as $$
declare v_children uuid[];
begin
  if jsonb_typeof(p_ids) is distinct from 'array' then
    raise exception 'Child item ids must be an array.' using errcode = '22023';
  end if;
  select array_agg(value::uuid order by value::uuid) into v_children from jsonb_array_elements_text(p_ids);
  if coalesce(cardinality(v_children), 0) = 0 or array_position(v_children, null) is not null then
    raise exception 'Select at least one child item.' using errcode = '22023';
  end if;
  if cardinality(v_children) <> (select count(distinct id) from unnest(v_children) as c(id)) then
    raise exception 'A child item can appear only once in a link.' using errcode = '22023';
  end if;
  return v_children;
end;
$$;

-- Call under the company lock. An edit validates the replacement graph with
-- the current event excluded, so moving its own edges cannot conflict with itself.
create or replace function public.validate_trace_links(
  p_company uuid, p_parent uuid, p_children uuid[], p_type uuid, p_exclude uuid
) returns void language plpgsql set search_path = public, pg_temp as $$
declare
  v_child_type uuid;
  v_parent_type uuid;
  v_conflict record;
begin
  if p_parent = any(p_children) then
    raise exception 'An item cannot be linked to itself.' using errcode = '22023';
  end if;
  perform 1 from public.items
  where company_id = p_company and (id = p_parent or id = any(p_children))
  order by id for share;
  select t.child_type_id, t.id into v_child_type, v_parent_type
  from public.items i join public.item_types t on t.id = i.item_type_id
  where i.id = p_parent and i.company_id = p_company and t.company_id = p_company
  for share of t;
  if not found then
    raise exception 'The parent item is not available to your company.' using errcode = '42501';
  end if;
  if p_type is not null and v_parent_type <> p_type then
    raise exception 'Choose a parent item of the trace configured type.' using errcode = '22023';
  end if;
  if v_child_type is null then
    raise exception 'The parent item type does not accept child items.' using errcode = '22023';
  end if;
  if (select count(*) from public.items where id = any(p_children) and company_id = p_company)
     <> cardinality(p_children) then
    raise exception 'All child items must belong to your company.' using errcode = '42501';
  end if;
  if exists (select 1 from public.items where id = any(p_children) and item_type_id <> v_child_type) then
    raise exception 'A child item has the wrong type for this parent.' using errcode = '22023';
  end if;
  select c.id as child_id, ct.name as child_type, p.id as parent_id, pt.name as parent_type into v_conflict
  from public.link_items li
  join public.links l on l.link_id = li.link_id
  join public.items p on p.id = l.parent_item_id
  join public.item_types pt on pt.id = p.item_type_id
  join public.items c on c.id = li.child_item_id
  join public.item_types ct on ct.id = c.item_type_id
  where li.child_item_id = any(p_children) and p.company_id = p_company
    and p.item_type_id = v_parent_type and p.id <> p_parent and l.link_id is distinct from p_exclude
  order by li.child_item_id, l.linked_at, l.link_id limit 1;
  if found then
    raise exception '% % is already linked to % %.',
      v_conflict.child_type, v_conflict.child_id, v_conflict.parent_type, v_conflict.parent_id using errcode = '23505';
  end if;
  if exists (
    with recursive descendants(item_id) as (
      select unnest(p_children)
      union
      select li.child_item_id from descendants d
      join public.links l on l.parent_item_id = d.item_id and l.link_id is distinct from p_exclude
      join public.link_items li on li.link_id = l.link_id
    ) select 1 from descendants where item_id = p_parent
  ) then
    raise exception 'This link would create a cycle.' using errcode = '22023';
  end if;
end;
$$;

-- Supersede the Item linking definition for both existing and fresh databases.
create or replace function public.create_link(
  p_link_id uuid, p_parent_item_id uuid, p_child_item_ids jsonb,
  p_location_id uuid, p_details jsonb, p_linked_at timestamptz
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_children uuid[];
  v_existing public.links%rowtype;
  v_original jsonb;
begin
  if auth.uid() is null or v_company is null then
    raise exception 'Sign in with an active company account.' using errcode = '42501';
  end if;
  if p_details ? '_trace_original_submission' then
    raise exception 'Trace details contain a reserved key.' using errcode = '22023';
  end if;
  v_children := public.trace_child_ids(p_child_item_ids);
  perform 1 from public.companies where id = v_company for update;
  select * into v_existing from public.links where link_id = p_link_id;
  if found then
    if v_existing.linked_by <> auth.uid() or not exists (
      select 1 from public.items where id = v_existing.parent_item_id and company_id = v_company
    ) then
      raise exception 'This link is not available to your account.' using errcode = '42501';
    end if;
    v_original := coalesce(v_existing.details -> '_trace_original_submission', public.get_link(p_link_id));
    if v_original -> 'parent_item_id' is distinct from to_jsonb(p_parent_item_id)
       or v_original -> 'location_id' is distinct from coalesce(to_jsonb(p_location_id), 'null'::jsonb)
       or v_original -> 'details' is distinct from p_details
       or v_existing.linked_at is distinct from p_linked_at
       or v_original -> 'child_item_ids' is distinct from to_jsonb(v_children) then
      raise exception 'This link id was already used for different data.' using errcode = '23505';
    end if;
    return public.get_link(p_link_id);
  end if;

  perform public.validate_trace_links(v_company, p_parent_item_id, v_children, null, null);
  if p_location_id is not null and not exists (
    select 1 from public.locations where location_id = p_location_id and company_id = v_company
  ) then
    raise exception 'The location is not available to your company.' using errcode = '42501';
  end if;
  insert into public.links (link_id, parent_item_id, linked_by, location_id, child_count, details, linked_at)
  values (p_link_id, p_parent_item_id, auth.uid(), p_location_id, cardinality(v_children), p_details, p_linked_at);
  insert into public.link_items (link_id, child_item_id)
  select p_link_id, id from unnest(v_children) as c(id);
  return public.get_link(p_link_id);
end;
$$;

create or replace function public.update_trace_instance(
  p_link_id uuid, p_expected jsonb, p_parent_item_id uuid, p_child_item_ids jsonb,
  p_location_id uuid, p_details jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  v_existing public.links%rowtype;
  v_children uuid[];
  v_current jsonb;
  v_parent_type uuid;
begin
  if v_company is null or not public.is_admin() then
    raise exception 'Only active company admins can edit trace instances.' using errcode = '42501';
  end if;
  perform 1 from public.companies where id = v_company for update;
  select l.* into v_existing from public.links l join public.items i on i.id = l.parent_item_id
  where l.link_id = p_link_id and i.company_id = v_company;
  if not found then
    raise exception 'This trace instance is not available to your company.' using errcode = '42501';
  end if;
  v_children := public.trace_child_ids(p_child_item_ids);
  if p_parent_item_id is null or jsonb_typeof(p_details) is distinct from 'object'
     or p_details ? '_trace_original_submission' then
    raise exception 'Choose a parent item and provide valid trace details.' using errcode = '22023';
  end if;
  v_current := public.get_link(p_link_id);
  v_current := jsonb_build_object('parent_item_id', v_current -> 'parent_item_id',
    'child_item_ids', v_current -> 'child_item_ids', 'location_id', v_current -> 'location_id', 'details', v_current -> 'details');
  -- A lost response can be retried with the same requested values.
  if v_current = jsonb_build_object('parent_item_id', p_parent_item_id, 'child_item_ids', v_children,
    'location_id', p_location_id, 'details', p_details) then
    return;
  end if;
  if v_current is distinct from p_expected then
    raise exception 'This trace changed since you opened it. Close the editor and refresh Trace Records.' using errcode = '40001';
  end if;
  if (p_details - 'note') is distinct from ((v_current -> 'details') - 'note') then
    raise exception 'Only the note in trace details can be edited.' using errcode = '22023';
  end if;
  if p_location_id is not null and not exists (
    select 1 from public.locations where location_id = p_location_id and company_id = v_company
  ) then
    raise exception 'The location is not available to your company.' using errcode = '42501';
  end if;
  if p_parent_item_id <> v_existing.parent_item_id or to_jsonb(v_children) <> v_current -> 'child_item_ids' then
    select coalesce(t.parent_type_id, i.item_type_id) into v_parent_type
    from public.items i left join public.trace_types t on t.id = v_existing.trace_type_id
    where i.id = v_existing.parent_item_id;
    perform public.validate_trace_links(v_company, p_parent_item_id, v_children, v_parent_type, p_link_id);
    delete from public.link_items where link_id = p_link_id and child_item_id <> all(v_children);
    insert into public.link_items (link_id, child_item_id)
    select p_link_id, id from unnest(v_children) as c(id) on conflict do nothing;
  end if;
  update public.links set parent_item_id = p_parent_item_id, location_id = p_location_id,
    child_count = cardinality(v_children), details = p_details || jsonb_build_object(
      '_trace_original_submission', coalesce(v_existing.details -> '_trace_original_submission', v_current))
  where link_id = p_link_id;
end;
$$;

revoke all on function public.trace_child_ids(jsonb),
  public.validate_trace_links(uuid, uuid, uuid[], uuid, uuid) from public, anon, authenticated;
revoke all on function public.update_trace_instance(uuid, jsonb, uuid, jsonb, uuid, jsonb) from public, anon;
grant execute on function public.update_trace_instance(uuid, jsonb, uuid, jsonb, uuid, jsonb) to authenticated;

commit;

-- ============================================================================
-- Account invites (Sprint 2, #5). Safe to run again on an existing project.
-- ============================================================================

-- The email an employee was invited with, stored lowercase. Only the invite route
-- (service key), the backfill below and seed.sql write it; only admins can read
-- it, through team_members() below.
alter table profiles add column if not exists email text;

-- Fill it in for accounts made before this section (e.g. the seeded admin and
-- employee), so they show on the team list and can be invited back if removed.
update profiles p set email = lower(u.email)
from auth.users u
where u.id = p.id and p.email is null and u.email is not null;

-- Set when an admin removes someone from the team. Their profile stays so their
-- past scans still show who made them, but they lose all access: the two helpers
-- every policy uses treat a removed person as having no company and no role.
-- (The remove route also blocks them from signing in.)
alter table profiles add column if not exists removed_at timestamptz;

create or replace function public.my_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid() and removed_at is null
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and removed_at is null)
$$;

-- Column permissions: everyone keeps reading names and roles (scans and the
-- recent-scans page need them), but nobody reads or edits email directly.
revoke select, update on profiles from anon, authenticated;
grant select (id, company_id, full_name, role, created_at) on profiles to authenticated;
grant update (full_name, role) on profiles to authenticated;

-- The admin's team, with each person's email, whether they've accepted their
-- invite yet (signed in at least once), and when they were removed, if they were
-- (#10: the Users list can show removed people so admins can bring them back).
-- Admins only. Dropped first because its columns changed; safe to run again.
drop function if exists public.team_members();
create function public.team_members()
returns table (id uuid, full_name text, email text, role text, created_at timestamptz, pending boolean, removed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Only admins can see the team.' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.email, p.role, p.created_at, (u.last_sign_in_at is null), p.removed_at
    from profiles p join auth.users u on u.id = p.id
    where p.company_id = my_company_id()
    order by p.full_name;
end;
$$;

revoke all on function public.team_members() from public;
grant execute on function public.team_members() to authenticated;

-- ============================================================================
-- Reports (#16 customer reports, #11 employee help). Safe to run again.
-- ============================================================================

-- One inbox for admins: problems consumers report from an item's trace page,
-- and help requests employees send from the field app (e.g. "I scanned the wrong
-- bin"). Nobody writes this table directly: the two submit functions below check
-- and fill in every column, and set_report_status() handles resolving.
create table if not exists reports (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references companies(id) on delete cascade,
  source       text not null check (source in ('customer', 'employee')),
  item_id      uuid references items(id) on delete set null,
  category     text not null,
  message      text not null check (char_length(message) between 1 and 1000),
  contact      text check (contact is null or char_length(contact) <= 254),
  submitted_by uuid references profiles(id) on delete set null,
  status       text not null default 'new' check (status in ('new', 'resolved')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references profiles(id) on delete set null,
  constraint reports_category check (
    (source = 'customer' and category in ('quality', 'damaged', 'label', 'other'))
    or (source = 'employee' and category in ('wrong_scan', 'wrong_item', 'app_problem', 'other'))
  )
);
create index if not exists reports_company_created on reports (company_id, created_at desc);
create index if not exists reports_item_created on reports (item_id, created_at desc);
-- For the per-person help limit.
create index if not exists reports_submitted_by_created on reports (submitted_by, created_at desc) where submitted_by is not null;

alter table reports enable row level security;
revoke all on reports from anon, authenticated;

-- Anyone who scanned an item's QR code (no account needed) can report a problem
-- with it. Limited to 5 reports per item per hour so the inbox can't be flooded.
create or replace function public.submit_customer_report(p_item_id uuid, p_category text, p_message text, p_contact text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  v_company uuid;
  v_message text := regexp_replace(coalesce(p_message, ''), '^\s+|\s+$', '', 'g'); -- all whitespace, not just spaces
  v_contact text := nullif(regexp_replace(coalesce(p_contact, ''), '^\s+|\s+$', '', 'g'), '');
  v_id uuid;
begin
  select company_id into v_company from items where id = p_item_id;
  if v_company is null then
    raise exception 'That item wasn''t found.' using errcode = 'P0002';
  end if;
  if p_category is null or p_category not in ('quality', 'damaged', 'label', 'other') then
    raise exception 'Choose what went wrong.' using errcode = '22023';
  end if;
  if char_length(v_message) = 0 then
    raise exception 'Tell us what happened.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep it under 1000 characters.' using errcode = '22023';
  end if;
  if v_contact is not null and (char_length(v_contact) > 254 or v_contact !~ '^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') then
    raise exception 'That email doesn''t look right.' using errcode = '22023';
  end if;
  -- One at a time per product, so a burst of calls can't all slip under the limit.
  perform pg_advisory_xact_lock(hashtext('report:' || p_item_id::text));
  if (select count(*) from reports where item_id = p_item_id and source = 'customer' and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'This item has had a lot of reports in the last hour. Please try again later.' using errcode = 'PT429';
  end if;
  insert into reports (company_id, source, item_id, category, message, contact)
  values (v_company, 'customer', p_item_id, p_category, v_message, lower(v_contact))
  returning id into v_id;
  return v_id;
end;
$$;
-- Server-only: /api/reports calls this with the service role after its own checks
-- (hidden bot field, size limit), so nobody can skip them by calling the database
-- directly with the public key. The per-product limit above still applies.
revoke all on function public.submit_customer_report(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_customer_report(uuid, text, text, text) to service_role;

-- A signed-in employee (or admin) asks their admins for help, optionally about one
-- of their company's items. 20 requests an hour per person.
create or replace function public.submit_help_request(p_category text, p_message text, p_item_id uuid default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  v_company uuid := my_company_id();
  v_message text := regexp_replace(coalesce(p_message, ''), '^\s+|\s+$', '', 'g'); -- all whitespace, not just spaces
  v_id uuid;
begin
  if v_company is null then
    raise exception 'Sign in again to send a request.' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('wrong_scan', 'wrong_item', 'app_problem', 'other') then
    raise exception 'Choose what the problem is.' using errcode = '22023';
  end if;
  if char_length(v_message) = 0 then
    raise exception 'Describe what happened.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep it under 1000 characters.' using errcode = '22023';
  end if;
  if p_item_id is not null and not exists (select 1 from items where id = p_item_id and company_id = v_company) then
    raise exception 'That item wasn''t found.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('help:' || auth.uid()::text));
  if (select count(*) from reports where submitted_by = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You''ve sent a lot of requests in the last hour. Please try again later.' using errcode = 'PT429';
  end if;
  insert into reports (company_id, source, item_id, category, message, submitted_by)
  values (v_company, 'employee', p_item_id, p_category, v_message, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_help_request(text, text, uuid) from public, anon;
grant execute on function public.submit_help_request(text, text, uuid) to authenticated;

-- The admin's inbox: every report for their company, newest first, with the item's
-- type and the names of who sent and who resolved it. Admins only.
-- The admin inbox, one page at a time. Filters run here, before the page limit, so an
-- older open report can't be hidden behind newer ones. Pages go newest first; pass the
-- last row's created_at and id to get the next page.
drop function if exists public.company_reports();
drop function if exists public.company_reports(text, text, text, timestamptz, uuid, int);
create function public.company_reports(
  p_source text,
  p_status text default null,          -- 'new', 'resolved', or null for all
  p_query text default null,           -- every word must appear somewhere in the report
  p_before_created timestamptz default null,
  p_before_id uuid default null,
  p_limit int default 50
)
returns table (
  id uuid, source text, item_id uuid, item_type text, category text, message text, contact text,
  submitted_by_name text, status text, created_at timestamptz, resolved_at timestamptz, resolved_by_name text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_words text[] := array(
    select w from regexp_split_to_table(lower(coalesce(p_query, '')), '\s+') w where w <> ''
  );
begin
  if not is_admin() then
    raise exception 'Only admins can see reports.' using errcode = '42501';
  end if;
  return query
    select r.id, r.source, r.item_id, t.name, r.category, r.message, r.contact,
           sp.full_name, r.status, r.created_at, r.resolved_at, rp.full_name
    from reports r
    left join items i on i.id = r.item_id
    left join item_types t on t.id = i.item_type_id
    left join profiles sp on sp.id = r.submitted_by
    left join profiles rp on rp.id = r.resolved_by
    where r.company_id = my_company_id()
      and r.source = p_source
      and (p_status is null or r.status = p_status)
      and (p_before_created is null or (r.created_at, r.id) < (p_before_created, p_before_id))
      and not exists (
        select 1 from unnest(v_words) w
        where position(w in lower(concat_ws(' ', r.message, r.contact, sp.full_name, t.name, r.item_id::text, r.category,
          -- the labels the app shows (keep in step with src/lib/reports.ts)
          case r.category
            when 'quality' then 'taste or quality' when 'damaged' then 'damaged or spoiled'
            when 'label' then 'wrong or missing label' when 'wrong_scan' then 'i scanned the wrong item'
            when 'wrong_item' then 'an item was registered wrong' when 'app_problem' then 'the app isn''t working'
            else 'something else' end))) = 0
      )
    order by r.created_at desc, r.id desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;
revoke all on function public.company_reports(text, text, text, timestamptz, uuid, int) from public, anon;
grant execute on function public.company_reports(text, text, text, timestamptz, uuid, int) to authenticated;

-- Open reports per inbox, for the counts on the Customers / Employees buttons.
create or replace function public.report_open_counts()
returns table (customer bigint, employee bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Only admins can see reports.' using errcode = '42501';
  end if;
  return query
    select count(*) filter (where r.source = 'customer'), count(*) filter (where r.source = 'employee')
    from reports r
    where r.company_id = my_company_id() and r.status = 'new';
end;
$$;
revoke all on function public.report_open_counts() from public, anon;
grant execute on function public.report_open_counts() to authenticated;

-- What the field app shows under "Your requests": this person's own help requests.
drop function if exists public.my_help_requests();
create function public.my_help_requests()
returns table (id uuid, category text, message text, status text, created_at timestamptz, resolved_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.category, r.message, r.status, r.created_at, r.resolved_at
  from reports r
  where r.submitted_by = auth.uid() and r.company_id = my_company_id()
  order by r.created_at desc
  limit 20
$$;
revoke all on function public.my_help_requests() from public, anon;
grant execute on function public.my_help_requests() to authenticated;

-- Admins mark a report resolved (or reopen it). Returns false if there's no such
-- report in their company.
create or replace function public.set_report_status(p_id uuid, p_status text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Only admins can update reports.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('new', 'resolved') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  update reports
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then now() end,
         resolved_by = case when p_status = 'resolved' then auth.uid() end
   where id = p_id and company_id = my_company_id();
  return found;
end;
$$;
revoke all on function public.set_report_status(uuid, text) from public, anon;
grant execute on function public.set_report_status(uuid, text) to authenticated;

-- Help's "Which item?" list: items from the caller's own most recent batches (each
-- batch's parent, then its children), newest first, each item once. Runs as the caller,
-- so the links table's company rules apply; removed people get nothing.
create or replace function public.my_recent_items(p_limit int default 10)
returns table (item_id uuid, item_type text, linked_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with mine as (
    select l.link_id, l.linked_at, l.parent_item_id as item_id, 0 as pos
    from links l where l.linked_by = auth.uid()
    union all
    select l.link_id, l.linked_at, li.child_item_id, 1
    from links l join link_items li on li.link_id = l.link_id where l.linked_by = auth.uid()
  ), latest as (
    select distinct on (m.item_id) m.item_id, m.linked_at, m.link_id, m.pos
    from mine m order by m.item_id, m.linked_at desc, m.link_id desc, m.pos
  )
  select x.item_id, t.name, x.linked_at
  from latest x join items i on i.id = x.item_id join item_types t on t.id = i.item_type_id
  order by x.linked_at desc, x.link_id desc, x.pos, x.item_id
  limit greatest(1, least(coalesce(p_limit, 10), 50))
$$;
revoke all on function public.my_recent_items(int) from public, anon;
grant execute on function public.my_recent_items(int) to authenticated;
create index if not exists links_linked_by_time on links (linked_by, linked_at desc);
