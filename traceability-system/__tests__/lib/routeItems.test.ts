import { fetchRouteItems, fetchRouteShipment } from "@/lib/routeItems";
import type { SupabaseClient } from "@supabase/supabase-js";

const routeItemId = "route-item";
const sessionId = "session-1";

function routeClient() {
  const tables: Record<string, Record<string, unknown>[]> = {
    item_types: [
      { id: "truck-type", name: "Truck", child_type_id: null },
      { id: "route-type", name: "Route", child_type_id: "truck-type" },
      { id: "bin-type", name: "Bin", child_type_id: null },
    ],
    field_definitions: [{ item_type_id: "route-type", key: "route_name", label: "Route Name" }],
    items: [
      { id: routeItemId, item_type_id: "route-type", created_at: "2026-12-01T10:00:00Z", data: { route_name: "Merced delivery" } },
      { id: "truck-1", item_type_id: "truck-type", data: { location: "UC Merced" }, item_type: { name: "Truck" } },
      { id: "bin-1", item_type_id: "bin-type", data: { bin_name: "Orchard bin 1" }, item_type: { name: "Bin" } },
    ],
    route_sessions: [{
      id: sessionId, route_item_id: routeItemId, started_at: "2026-12-01T10:00:00Z",
      finalized_at: null, created_by: "employee-1",
    }],
    trips: [{ id: "trip-1", route_session_id: sessionId, truck_item_id: "truck-1", started_at: "2026-12-01T10:01:00Z" }],
    trip_stops: [{
      id: "stop-1", trip_id: "trip-1", stop_order: 1, label: "Saved location",
      latitude: null, longitude: null, recorded_at: "2026-12-01T10:02:00Z",
    }],
    scans: [{
      id: "scan-1", item_id: "bin-1", trip_stop_id: "stop-1", scanned_at: "2026-12-01T10:03:00Z",
      item: { data: { bin_name: "Orchard bin 1" }, item_type: { name: "Bin" } },
    }],
  };

  const from = (table: string) => {
    const filters = new Map<string, unknown>();
    let order: { column: string; ascending: boolean } | null = null;
    let range: [number, number] | null = null;
    const matches = () => {
      let rows = tables[table].filter((row) => [...filters].every(([key, value]) => {
        if (Array.isArray(value)) return value.includes(row[key]);
        return row[key] === value;
      }));
      if (order) rows = [...rows].sort((a, b) => String(a[order!.column]).localeCompare(String(b[order!.column])) * (order!.ascending ? 1 : -1));
      if (range) rows = rows.slice(range[0], range[1] + 1);
      return rows;
    };
    const result = () => Promise.resolve({ data: matches(), error: null });
    const chain = {
      select: () => chain,
      eq: (key: string, value: unknown) => { filters.set(key, value); return chain; },
      in: (key: string, value: unknown[]) => { filters.set(key, value); return chain; },
      order: (column: string, options: { ascending: boolean }) => { order = { column, ...options }; return chain; },
      range: (start: number, end: number) => { range = [start, end]; return chain; },
      single: async () => ({ data: matches()[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: matches()[0] ?? null, error: null }),
      then: (resolve: (value: Awaited<ReturnType<typeof result>>) => unknown, reject: (reason: unknown) => unknown) =>
        result().then(resolve, reject),
    };
    return chain;
  };
  return { from } as unknown as SupabaseClient;
}

it("lists shared Route items by their Route Name and associates active sessions", async () => {
  await expect(fetchRouteItems(routeClient())).resolves.toEqual([{
    id: routeItemId,
    name: "Merced delivery",
    createdAt: "2026-12-01T10:00:00Z",
    session: {
      id: sessionId,
      startedAt: "2026-12-01T10:00:00Z",
      finalizedAt: null,
      createdBy: "employee-1",
    },
  }]);
});

it("shows recorded stops and items by their saved stop association", async () => {
  const shipment = await fetchRouteShipment(routeClient(), routeItemId);
  expect(shipment.routeItem.name).toBe("Merced delivery");
  expect(shipment.stops).toEqual([{
    id: "stop-1",
    tripId: "trip-1",
    stopOrder: 1,
    truckItemId: "truck-1",
    truckLabel: "UC Merced",
    label: "Saved location",
    latitude: null,
    longitude: null,
    recordedAt: "2026-12-01T10:02:00Z",
    scans: [{
      id: "scan-1",
      itemId: "bin-1",
      label: "Orchard bin 1",
      scannedAt: "2026-12-01T10:03:00Z",
    }],
  }]);
});
