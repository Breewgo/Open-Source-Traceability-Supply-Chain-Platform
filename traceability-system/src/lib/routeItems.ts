import type { SupabaseClient } from "@supabase/supabase-js";

type DbClient = Pick<SupabaseClient, "from">;

export type RouteItemOption = {
  id: string;
  name: string;
  createdAt: string;
  session: { id: string; startedAt: string; finalizedAt: string | null; createdBy: string } | null;
};

export type RouteShipmentScan = { id: string; itemId: string; label: string; scannedAt: string };
export type RouteShipmentStop = {
  id: string;
  tripId: string;
  stopOrder: number;
  truckItemId: string;
  truckLabel: string;
  label: string;
  latitude: number | null;
  longitude: number | null;
  recordedAt: string;
  scans: RouteShipmentScan[];
};
export type RouteShipment = {
  routeItem: RouteItemOption;
  session: RouteItemOption["session"];
  stops: RouteShipmentStop[];
};

type ItemRow = { id: string; data: unknown; created_at: string };
type RouteTypeRow = { id: string; name: string; child_type_id: string | null };
type FieldRow = { key: string; label: string };
type SessionRow = { id: string; route_item_id: string; started_at: string; finalized_at: string | null; created_by: string };
type TripRow = { id: string; truck_item_id: string; started_at: string };
type StopRow = {
  id: string; trip_id: string; stop_order: number; label: string;
  latitude: number | null; longitude: number | null; recorded_at: string;
};
type RelatedType = { name: string } | { name: string }[] | null;
type TruckRow = { id: string; data: unknown; item_type: RelatedType };
type ScanRow = {
  id: string; item_id: string; trip_stop_id: string; scanned_at: string;
  item: { data: unknown; item_type: RelatedType } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function routeNameField(fields: FieldRow[]) {
  return fields.find(({ key, label }) =>
    key.trim().toLowerCase() === "route_name" || label.trim().toLowerCase() === "route name"
  );
}

function readName(data: unknown, key: string | undefined, fallback: string) {
  if (!isRecord(data)) return fallback;
  const value = key ? data[key] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function itemLabel(id: string, data: unknown, typeName: string | null) {
  const values = isRecord(data) ? data : {};
  const candidate = [
    values.name, values.bin_name, values.truck_name, values.location, values.location_name,
    values["Name"], values["Bin Name"], values["Location Name"],
  ]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return candidate?.trim() ?? `${typeName ?? "Item"} ${id.slice(-8)}`;
}

function relatedTypeName(type: RelatedType) {
  return (Array.isArray(type) ? type[0]?.name : type?.name) ?? null;
}

async function fetchAll<T>(query: (start: number, end: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await query(start, start + 499);
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("The server returned invalid route item data.");
    rows.push(...data as T[]);
    if (data.length < 500) return rows;
  }
}

export async function fetchRouteItems(client: DbClient): Promise<RouteItemOption[]> {
  const { data: typesData, error: typesError } = await client.from("item_types")
    .select("id, name, child_type_id");
  if (typesError) throw new Error(typesError.message);
  const routeTypes = ((typesData ?? []) as RouteTypeRow[])
    .filter((type) => type.name.trim().toLowerCase() === "route");
  if (routeTypes.length !== 1) {
    throw new Error(routeTypes.length
      ? "More than one Route object type is configured in this company."
      : "Create a Route object with Truck as its child type before recording shipments.");
  }
  const routeType = routeTypes[0];
  if (!routeType.child_type_id) throw new Error("Configure Truck as the Route object's child type.");
  const { data: childType, error: childError } = await client.from("item_types")
    .select("name").eq("id", routeType.child_type_id).single();
  if (childError) throw new Error(childError.message);
  if (typeof childType?.name !== "string" || childType.name.trim().toLowerCase() !== "truck") {
    throw new Error("Configure Truck as the Route object's child type.");
  }

  const { data: fieldsData, error: fieldsError } = await client.from("field_definitions")
    .select("key, label").eq("item_type_id", routeType.id);
  if (fieldsError) throw new Error(fieldsError.message);
  const nameField = routeNameField((fieldsData ?? []) as FieldRow[]);
  if (!nameField) throw new Error('Add a "Route Name" field to the Route object before recording shipments.');

  const itemRows = await fetchAll<ItemRow>((start, end) => client.from("items")
    .select("id, data, created_at").eq("item_type_id", routeType.id)
    .order("id", { ascending: true }).range(start, end));
  if (!itemRows.length) return [];

  const { data: sessionsData, error: sessionsError } = await client.from("route_sessions")
    .select("id, route_item_id, started_at, finalized_at, created_by")
    .in("route_item_id", itemRows.map(({ id }) => id));
  if (sessionsError) throw new Error(sessionsError.message);
  const sessions = new Map(
    ((sessionsData ?? []) as SessionRow[]).map((session) => [session.route_item_id, session])
  );

  return itemRows.map((item) => {
    const session = sessions.get(item.id);
    return {
      id: item.id,
      name: readName(item.data, nameField.key, `Route ${item.id.slice(-8)}`),
      createdAt: item.created_at,
      session: session ? {
        id: session.id,
        startedAt: session.started_at,
        finalizedAt: session.finalized_at,
        createdBy: session.created_by,
      } : null,
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchRouteShipment(client: DbClient, routeItemId: string): Promise<RouteShipment> {
  const options = await fetchRouteItems(client);
  const routeItem = options.find((item) => item.id === routeItemId);
  if (!routeItem) throw new Error("This Route item is unavailable to your company.");
  const session = routeItem.session;
  if (!session) return { routeItem, session: null, stops: [] };

  const { data: tripsData, error: tripsError } = await client.from("trips")
    .select("id, truck_item_id, started_at").eq("route_session_id", session.id)
    .order("started_at", { ascending: true });
  if (tripsError) throw new Error(tripsError.message);
  const trips = (tripsData ?? []) as TripRow[];
  if (!trips.length) return { routeItem, session, stops: [] };

  const { data: stopsData, error: stopsError } = await client.from("trip_stops")
    .select("id, trip_id, stop_order, label, latitude, longitude, recorded_at")
    .in("trip_id", trips.map((trip) => trip.id));
  if (stopsError) throw new Error(stopsError.message);
  const tripOrder = new Map(trips.map((trip, index) => [trip.id, index]));
  const stops = ((stopsData ?? []) as StopRow[])
    .sort((a, b) =>
      (tripOrder.get(a.trip_id) ?? Number.MAX_SAFE_INTEGER) -
        (tripOrder.get(b.trip_id) ?? Number.MAX_SAFE_INTEGER) ||
      a.stop_order - b.stop_order
    );
  const stopIds = stops.map(({ id }) => id);

  const [trucksData, scansData] = await Promise.all([
    client.from("items").select("id, data, item_type:item_types(name)")
      .in("id", trips.map((trip) => trip.truck_item_id)),
    stopIds.length
      ? client.from("scans")
          .select("id, item_id, trip_stop_id, scanned_at, item:items(data, item_type:item_types(name))")
          .in("trip_stop_id", stopIds).order("scanned_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (trucksData.error) throw new Error(trucksData.error.message);
  if (scansData.error) throw new Error(scansData.error.message);

  const trucks = new Map(((trucksData.data ?? []) as TruckRow[]).map((truck) => [
    truck.id, itemLabel(truck.id, truck.data, relatedTypeName(truck.item_type) ?? "Truck"),
  ]));
  const scansByStop = new Map<string, RouteShipmentScan[]>();
  for (const scan of (scansData.data ?? []) as ScanRow[]) {
    const entries = scansByStop.get(scan.trip_stop_id) ?? [];
    entries.push({
      id: scan.id,
      itemId: scan.item_id,
      label: itemLabel(scan.item_id, scan.item?.data, relatedTypeName(scan.item?.item_type ?? null) ?? "Item"),
      scannedAt: scan.scanned_at,
    });
    scansByStop.set(scan.trip_stop_id, entries);
  }
  const tripById = new Map(trips.map((trip) => [trip.id, trip]));

  return {
    routeItem,
    session,
    stops: stops.map((stop) => ({
      id: stop.id,
      tripId: stop.trip_id,
      stopOrder: stop.stop_order,
      truckItemId: tripById.get(stop.trip_id)?.truck_item_id ?? "",
      truckLabel: trucks.get(tripById.get(stop.trip_id)?.truck_item_id ?? "") ?? "Truck",
      label: stop.label,
      latitude: stop.latitude,
      longitude: stop.longitude,
      recordedAt: stop.recorded_at,
      scans: scansByStop.get(stop.id) ?? [],
    })),
  };
}
