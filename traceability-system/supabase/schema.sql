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
  created_at timestamptz not null default now()
);

-- A trip groups one Truck's journey; ordered stops are shared by all bins scanned there.
create table trips (
  id uuid primary key,
  company_id uuid not null references companies(id) on delete cascade,
  truck_item_id uuid not null references items(id) on delete restrict,
  created_by uuid not null references profiles(id),
  started_at timestamptz not null,
  ended_at timestamptz
);

create table trip_stops (
  id uuid primary key,
  trip_id uuid not null references trips(id) on delete cascade,
  stop_order int not null check (stop_order > 0),
  label text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  recorded_at timestamptz not null,
  created_by uuid not null references profiles(id),
  unique (trip_id, stop_order)
);



create index on item_types (company_id);
create index on field_definitions (item_type_id, sort_order);
create index on items (company_id, item_type_id);
create index on trips (company_id, started_at desc);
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

create policy "read company trips" on trips
  for select to authenticated using (company_id = my_company_id());
create policy "create company trips" on trips
  for insert to authenticated
  with check (
    company_id = my_company_id()
    and created_by = auth.uid()
    and exists (
      select 1 from items i join item_types t on t.id = i.item_type_id
      where i.id = truck_item_id and i.company_id = my_company_id() and t.name = 'Truck'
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

create index on scans (company_id, received_at desc);
create index on scans (item_id, scanned_at desc);
create index on scans (trip_stop_id);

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

create or replace function public.trace_stops(p_item_id uuid)
returns table (id uuid, label text, latitude double precision,
               longitude double precision, recorded_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.label, s.latitude, s.longitude, s.recorded_at
  from trip_stops s
  join trips t on t.id = s.trip_id
  where s.trip_id in (
    select st.trip_id
    from scans sc join trip_stops st on st.id = sc.trip_stop_id
    where sc.item_id = p_item_id
  )
  order by t.started_at, s.stop_order
$$;

revoke all on function public.trace_stops(uuid) from public;
grant execute on function public.trace_stops(uuid) to anon, authenticated;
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




-- Trips table is for the trace map, not the core traceability app. It is a simple
-- table of stops (lat/lon) for each item, so the map can show where it has been. The app generates the ids, so re-sending the same queued stop can't add a second row.
create table trips (
  id          uuid primary key,
  company_id  uuid not null references companies(id) on delete cascade,
  truck_item_id uuid not null references items(id),
  created_by  uuid not null references profiles(id),
  started_at  timestamptz not null,                -- device clock: when the trip started
  ended_at    timestamptz,                        -- device clock: when the trip ended
);

create table trip_stops (
  id          uuid primary key,
  trip_id     uuid not null references trips(id) on delete cascade,
  stop_order   int not null check (stop_order > 0),
  label       text not null,
  latitude    double precision not null (latitude between -90 and 90),
  longitude   double precision not null (longitude between -180 and 180),
  recorded_at  timestamptz not null,
  unique (trip_id, stop_order)
);

alter table scans
  add column trip_id uuid references trip_stops(id) on delete set null;

create index if not exists scans_trip_stop_id_idx on scans (trip_stop_id);