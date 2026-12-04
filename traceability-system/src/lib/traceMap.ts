import "server-only";
import { createAdminClient } from "./supabaseAdmin";

export type TraceMapStop = {
  id: string;
  tripId?: string;
  label: string;
  latitude: number | null;
  longitude: number | null;
  recordedAt?: string;
};

export type TraceMapResult = { stops: TraceMapStop[] };

type StopRow = {
  trip_id: string;
  id: string;
  label: string;
  latitude: number | null;
  longitude: number | null;
  recorded_at: string;
};

export async function getTraceMapStops(itemID: string): Promise<TraceMapResult> {
  const client = createAdminClient();
  if (!client) throw new Error("Truck route lookup requires SUPABASE_SERVICE_ROLE_KEY.");

  const { data, error } = await client.rpc("trace_stops", { p_item_id: itemID });
  if (error) throw new Error(error.message);

  return mapTraceRows((data ?? []) as StopRow[]);
}

export async function getTraceMapRoute(routeID: string): Promise<TraceMapResult> {
  const client = createAdminClient();
  if (!client) throw new Error("Truck route lookup requires SUPABASE_SERVICE_ROLE_KEY.");

  const { data, error } = await client.rpc("trace_route_stops", { p_route_id: routeID });
  if (error) throw new Error(error.message);

  return mapTraceRows((data ?? []) as StopRow[]);
}

function mapTraceRows(rows: StopRow[]): TraceMapResult {
  const stops: TraceMapStop[] = [];
  const seenTripIds = new Set<string>();
  for (const stop of rows) {
    if (seenTripIds.has(stop.trip_id)) continue;
    seenTripIds.add(stop.trip_id);

    stops.push({
      id: stop.id,
      tripId: stop.trip_id,
      label: stop.label,
      latitude: stop.latitude,
      longitude: stop.longitude,
      recordedAt: stop.recorded_at,
    });
  }
  return { stops };
}