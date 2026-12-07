-- Attach each shipment's existing route session to one Route item.
-- Legacy route sessions are retained with a null route_item_id.

begin;

create unique index if not exists items_id_company_id_key
  on public.items (id, company_id);

do $$
begin
  if exists (
    select 1
    from public.trips t
    join public.items i on i.id = t.truck_item_id
    where t.company_id <> i.company_id
  ) then
    raise exception
      'Cannot upgrade Route shipping: existing trips and trucks belong to different companies.';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass
      and conname = 'trips_truck_item_company_fkey'
  ) then
    alter table public.trips
      add constraint trips_truck_item_company_fkey
      foreign key (truck_item_id, company_id)
      references public.items(id, company_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass
      and conname = 'trips_route_session_company_fkey'
  ) then
    alter table public.trips
      add constraint trips_route_session_company_fkey
      foreign key (route_session_id, company_id)
      references public.route_sessions(id, company_id) on delete cascade;
  end if;

  alter table public.trips
    drop constraint if exists trips_truck_item_id_fkey;
  alter table public.trips
    drop constraint if exists trips_route_session_id_fkey;
end $$;

alter table public.route_sessions
  add column if not exists route_item_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.route_sessions'::regclass
      and conname = 'route_sessions_route_item_id_key'
  ) then
    alter table public.route_sessions
      add constraint route_sessions_route_item_id_key unique (route_item_id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.route_sessions'::regclass
      and conname = 'route_sessions_route_item_company_fkey'
  ) then
    alter table public.route_sessions
      add constraint route_sessions_route_item_company_fkey
      foreign key (route_item_id, company_id)
      references public.items(id, company_id) on delete restrict;
  end if;
end $$;

drop policy if exists "create company route sessions" on public.route_sessions;
create policy "create company route sessions" on public.route_sessions
  for insert to authenticated
  with check (
    company_id = public.my_company_id()
    and created_by = auth.uid()
    and route_item_id is not null
    and exists (
      select 1
      from public.items i
      join public.item_types route_type on route_type.id = i.item_type_id
      join public.item_types truck_type on truck_type.id = route_type.child_type_id
      where i.id = route_sessions.route_item_id
        and i.company_id = route_sessions.company_id
        and lower(btrim(route_type.name)) = 'route'
        and lower(btrim(truck_type.name)) = 'truck'
    )
  );

drop policy if exists "finalize own route sessions" on public.route_sessions;
drop policy if exists "finalize company route sessions" on public.route_sessions;
create policy "finalize company route sessions" on public.route_sessions
  for update to authenticated
  using (company_id = public.my_company_id() and finalized_at is null)
  with check (
    company_id = public.my_company_id()
    and finalized_at is not null
    and exists (
      select 1
      from public.items i
      join public.item_types route_type on route_type.id = i.item_type_id
      join public.item_types truck_type on truck_type.id = route_type.child_type_id
      where i.id = route_sessions.route_item_id
        and i.company_id = route_sessions.company_id
        and lower(btrim(route_type.name)) = 'route'
        and lower(btrim(truck_type.name)) = 'truck'
    )
  );

create or replace function public.trace_stops(p_item_id uuid)
returns table (
  trip_id uuid,
  trip_started_at timestamptz,
  truck_item_id uuid,
  id uuid,
  label text,
  latitude double precision,
  longitude double precision,
  recorded_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with route_item_session as (
    select r.id as route_session_id
    from public.route_sessions r
    join public.items i on i.id = r.route_item_id and i.company_id = r.company_id
    join public.item_types it on it.id = i.item_type_id
    where r.route_item_id = p_item_id
      and r.finalized_at is not null
      and lower(btrim(it.name)) = 'route'
    order by r.finalized_at desc, r.id desc
    limit 1
  ),
  latest_route as (
    select r.id as route_session_id
    from public.scans sc
    join public.trip_stops s on s.id = sc.trip_stop_id
    join public.trips t on t.id = s.trip_id
    join public.route_sessions r on r.id = t.route_session_id
    where sc.item_id = p_item_id
      and r.finalized_at is not null
    order by r.finalized_at desc, r.id desc
    limit 1
  ),
  route_stops as (
    select distinct on (t.id)
           t.id as trip_id, t.started_at as trip_started_at, t.truck_item_id,
           s.id, s.label, s.latitude, s.longitude, s.recorded_at
    from public.route_sessions r
    join public.trips t on t.route_session_id = r.id and t.company_id = r.company_id
    join public.trip_stops s on s.trip_id = t.id
    where r.finalized_at is not null
      and (
        r.id = (select route_session_id from route_item_session)
        or (
          not exists (select 1 from route_item_session)
          and r.id = (select route_session_id from latest_route)
          and exists (
            select 1 from public.scans sc
            where sc.item_id = p_item_id and sc.trip_stop_id = s.id
          )
        )
      )
    order by t.id, s.stop_order
  )
  select trip_id, trip_started_at, truck_item_id, id, label,
         latitude, longitude, recorded_at
  from route_stops
  order by recorded_at, trip_id
$$;

drop function if exists public.trace_route_stops(uuid);

-- Route consumers see finalized stops through a service-role-only lookup.
update public.field_definitions f
set is_public = false
from public.item_types route_type
where route_type.id = f.item_type_id
  and lower(btrim(route_type.name)) = 'route'
  and (lower(btrim(f.key)) = 'route_name' or lower(btrim(f.label)) = 'route name');

drop function if exists public.trace_route_item_stops(uuid);

create or replace function public.trace_route_item_stops(p_route_item_id uuid)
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
    from public.route_sessions r
    join public.items route_item on route_item.id = r.route_item_id and route_item.company_id = r.company_id
    join public.item_types route_type on route_type.id = route_item.item_type_id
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
      from public.scans sc
      join public.items scanned_item on scanned_item.id = sc.item_id
      join public.item_types scanned_type on scanned_type.id = scanned_item.item_type_id
      where sc.trip_stop_id = s.id
        and sc.company_id = shipment.company_id
        and scanned_item.company_id = shipment.company_id
    ), '[]'::jsonb) as scans
  from shipment
  join public.trips t on t.route_session_id = shipment.id and t.company_id = shipment.company_id
  join public.trip_stops s on s.trip_id = t.id
  order by t.started_at, s.stop_order
$$;

revoke all on function public.trace_route_item_stops(uuid) from public, anon, authenticated;
grant execute on function public.trace_route_item_stops(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
