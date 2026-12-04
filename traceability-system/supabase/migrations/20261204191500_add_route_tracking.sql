-- Upgrade a database that already has the base traceability schema.
-- Adds route tracking without recreating or rewriting existing company, item,
-- profile, or scan records. Existing scans keep a null trip_stop_id.

begin;

create table if not exists public.route_sessions (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  started_at timestamptz not null,
  finalized_at timestamptz
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.route_sessions'::regclass
      and conname = 'route_sessions_id_company_id_key'
  ) then
    alter table public.route_sessions
      add constraint route_sessions_id_company_id_key unique (id, company_id);
  end if;
end $$;

create table if not exists public.trips (
  id uuid primary key,
  route_session_id uuid,
  company_id uuid not null references public.companies(id) on delete cascade,
  truck_item_id uuid not null references public.items(id) on delete restrict,
  created_by uuid not null references public.profiles(id),
  started_at timestamptz not null,
  ended_at timestamptz
);

-- Older deployments may have trip rows but not route sessions. Preserve those
-- rows and assign each legacy trip its own route session before requiring the FK.
alter table public.trips add column if not exists route_session_id uuid;

insert into public.route_sessions (id, company_id, created_by, started_at, finalized_at)
select distinct on (t.route_session_id)
       t.route_session_id, t.company_id, t.created_by, t.started_at, now()
from public.trips t
where t.route_session_id is not null
  and not exists (
    select 1 from public.route_sessions r where r.id = t.route_session_id
  )
order by t.route_session_id, t.started_at;

update public.trips
set route_session_id = id
where route_session_id is null;

insert into public.route_sessions (id, company_id, created_by, started_at)
select t.route_session_id, t.company_id, t.created_by, t.started_at
from public.trips t
where not exists (
  select 1 from public.route_sessions r where r.id = t.route_session_id
);

alter table public.trips alter column route_session_id set not null;

do $$
begin
  if exists (
    select 1
    from public.trips t
    join public.route_sessions r on r.id = t.route_session_id
    where t.company_id <> r.company_id
  ) then
    raise exception
      'Cannot upgrade route tracking: existing trips and route sessions belong to different companies.';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass
      and conname = 'trips_route_session_id_fkey'
  ) then
    alter table public.trips
      add constraint trips_route_session_id_fkey
      foreign key (route_session_id)
      references public.route_sessions(id) on delete cascade;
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
end $$;

create table if not exists public.trip_stops (
  id uuid primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  stop_order int not null check (stop_order > 0),
  label text not null,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  recorded_at timestamptz not null,
  created_by uuid not null references public.profiles(id),
  unique (trip_id, stop_order)
);

alter table public.trip_stops
  add column if not exists latitude double precision check (latitude between -90 and 90);
alter table public.trip_stops
  add column if not exists longitude double precision check (longitude between -180 and 180);
alter table public.trip_stops alter column latitude drop not null;
alter table public.trip_stops alter column longitude drop not null;

alter table public.scans
  add column if not exists trip_stop_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.scans'::regclass
      and conname = 'scans_trip_stop_id_fkey'
  ) then
    alter table public.scans
      add constraint scans_trip_stop_id_fkey
      foreign key (trip_stop_id)
      references public.trip_stops(id) on delete set null;
  end if;
end $$;

create index if not exists trips_company_started_at_idx
  on public.trips (company_id, started_at desc);
create index if not exists trips_route_session_id_idx
  on public.trips (route_session_id);
create index if not exists route_sessions_company_finalized_idx
  on public.route_sessions (company_id, finalized_at desc);
create index if not exists trip_stops_trip_id_stop_order_idx
  on public.trip_stops (trip_id, stop_order);
create index if not exists scans_trip_stop_id_idx
  on public.scans (trip_stop_id);

alter table public.route_sessions enable row level security;
alter table public.trips enable row level security;
alter table public.trip_stops enable row level security;

drop policy if exists "read company route sessions" on public.route_sessions;
create policy "read company route sessions" on public.route_sessions
  for select to authenticated using (company_id = public.my_company_id());

drop policy if exists "create company route sessions" on public.route_sessions;
create policy "create company route sessions" on public.route_sessions
  for insert to authenticated
  with check (company_id = public.my_company_id() and created_by = auth.uid());

drop policy if exists "finalize own route sessions" on public.route_sessions;
create policy "finalize own route sessions" on public.route_sessions
  for update to authenticated
  using (company_id = public.my_company_id() and created_by = auth.uid())
  with check (
    company_id = public.my_company_id()
    and created_by = auth.uid()
    and finalized_at is not null
  );

drop policy if exists "read company trips" on public.trips;
create policy "read company trips" on public.trips
  for select to authenticated using (company_id = public.my_company_id());

drop policy if exists "create company trips" on public.trips;
create policy "create company trips" on public.trips
  for insert to authenticated
  with check (
    company_id = public.my_company_id()
    and created_by = auth.uid()
    and exists (
      select 1 from public.route_sessions r
      where r.id = trips.route_session_id and r.company_id = trips.company_id
    )
    and exists (
      select 1
      from public.items i
      join public.item_types t on t.id = i.item_type_id
      where i.id = trips.truck_item_id
        and i.company_id = public.my_company_id()
        and lower(btrim(t.name)) = 'truck'
    )
  );

drop policy if exists "read company trip stops" on public.trip_stops;
create policy "read company trip stops" on public.trip_stops
  for select to authenticated using (
    exists (
      select 1 from public.trips t
      where t.id = trip_stops.trip_id and t.company_id = public.my_company_id()
    )
  );

drop policy if exists "create company trip stops" on public.trip_stops;
create policy "create company trip stops" on public.trip_stops
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.trips t
      where t.id = trip_stops.trip_id and t.company_id = public.my_company_id()
    )
  );

drop policy if exists "create own scans" on public.scans;
create policy "create own scans" on public.scans
  for insert to authenticated
  with check (
    company_id = public.my_company_id()
    and scanned_by = auth.uid()
    and exists (
      select 1 from public.items i
      where i.id = scans.item_id and i.company_id = public.my_company_id()
    )
    and (
      trip_stop_id is null
      or exists (
        select 1
        from public.trip_stops s
        join public.trips t on t.id = s.trip_id
        where s.id = scans.trip_stop_id and t.company_id = public.my_company_id()
      )
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'route_sessions'
  ) then
    alter publication supabase_realtime add table public.route_sessions;
  end if;
end $$;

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
  with latest_route as (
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
    from public.scans sc
    join public.trip_stops s on s.id = sc.trip_stop_id
    join public.trips t on t.id = s.trip_id
    where t.route_session_id = (select route_session_id from latest_route)
      and sc.item_id = p_item_id
    order by t.id, s.stop_order
  )
  select trip_id, trip_started_at, truck_item_id, id, label,
         latitude, longitude, recorded_at
  from route_stops
  order by recorded_at, trip_id
$$;

create or replace function public.trace_route_stops(p_route_id uuid)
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
  with route_stops as (
    select distinct on (t.id)
           t.id as trip_id, t.started_at as trip_started_at, t.truck_item_id,
           s.id, s.label, s.latitude, s.longitude, s.recorded_at
    from public.route_sessions r
    join public.trips t
      on t.route_session_id = r.id and t.company_id = r.company_id
    join public.trip_stops s on s.trip_id = t.id
    join public.items truck
      on truck.id = t.truck_item_id and truck.company_id = r.company_id
    where r.id = p_route_id
      and r.finalized_at is not null
    order by t.id, s.stop_order
  )
  select trip_id, trip_started_at, truck_item_id, id, label,
         latitude, longitude, recorded_at
  from route_stops
  order by recorded_at, trip_id
$$;

revoke all on function public.trace_stops(uuid) from public, anon, authenticated;
grant execute on function public.trace_stops(uuid) to service_role;
revoke all on function public.trace_route_stops(uuid) from public, anon, authenticated;
grant execute on function public.trace_route_stops(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
