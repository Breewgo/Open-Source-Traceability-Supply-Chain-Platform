import "server-only";
import { createAdminClient } from "./supabaseAdmin";

export type TraceMapStop = {
  id: string;
  tripId?: string;
  label: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
};

export type TraceMapResult = {
  stops: TraceMapStop[];
  unresolvedAddressCount: number;
};

type StopRow = {
  trip_id: string;
  trip_started_at: string;
  truck_item_id: string;
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  recorded_at: string;
};

type AddressData = {
  location?: string | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  postal?: string | null;
  country?: string | null;
};
type TruckRow = {
  id: string;
  data: (AddressData & { label?: string | null }) | null;
};
type StopCoords = Pick<TraceMapStop, "latitude" | "longitude">;

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_USER_AGENT = "Traceability System (https://github.com/cse120-ucm/F26-CSE-407)";
const MIN_REQUEST_INTERVAL = 1500;
const geocodeCache = new Map<string, Promise<StopCoords>>();
let geocodeQueue: Promise<void> = Promise.resolve();
let lastGeocodeStartedAt = 0;

function rateLimited<T>(fn: () => Promise<T>): Promise<T> {
  const result = geocodeQueue.then(async () => {
    const wait = MIN_REQUEST_INTERVAL - (Date.now() - lastGeocodeStartedAt);
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    lastGeocodeStartedAt = Date.now();
    return fn();
  });
  geocodeQueue = result.then(() => undefined, () => undefined);
  return result;
}

function addressKey(address: AddressData): string {
  return [address.street, address.city, address.state, address.postal, address.country]
    .map((part) => part?.trim().toLowerCase() ?? "")
    .join("|");
}

async function geocodeAddress(address: AddressData): Promise<StopCoords> {
  const key = addressKey(address);
  const cached = geocodeCache.get(key);
  if (cached) return cached;

  if (![address.street, address.city, address.state, address.postal, address.country].some(Boolean)) {
    throw new Error("A scanned truck item is missing its address.");
  }

  const request = rateLimited(async () => {
    const url = new URL(NOMINATIM_URL);
    if (address.street) url.searchParams.set("street", address.street);
    if (address.city) url.searchParams.set("city", address.city);
    if (address.state) url.searchParams.set("state", address.state);
    if (address.postal) url.searchParams.set("postalcode", address.postal);
    if (address.country) url.searchParams.set("country", address.country);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");

    const response = await fetch(url, {
      headers: { "User-Agent": NOMINATIM_USER_AGENT },
      next: { revalidate: 60 * 60 * 24 * 7 },
    });
    if (!response.ok) throw new Error(`Nominatim returned HTTP ${response.status}.`);

    const results: Array<{ lat: string; lon: string }> = await response.json();
    const first = results[0];
    if (!first) throw new Error("A scanned truck item's address could not be geocoded.");

    const latitude = Number(first.lat);
    const longitude = Number(first.lon);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error("Nominatim returned invalid truck address coordinates.");
    }
    return { latitude, longitude };
  }).catch((error: unknown) => {
    geocodeCache.delete(key);
    throw error;
  });

  geocodeCache.set(key, request);
  return request;
}

export async function getTraceMapStops(itemID: string): Promise<TraceMapResult> {
  const client = createAdminClient();
  if (!client) throw new Error("Truck route lookup requires SUPABASE_SERVICE_ROLE_KEY.");

  const { data, error } = await client.rpc("trace_stops", { p_item_id: itemID });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as StopRow[];
  const truckIds = [...new Set(rows.map((stop) => stop.truck_item_id))];
  if (truckIds.length === 0) return { stops: [], unresolvedAddressCount: 0 };

  const { data: truckData, error: truckError } = await client
    .from("items")
    .select("id, data")
    .in("id", truckIds);
  if (truckError) throw new Error(truckError.message);

  const trucks = new Map(
    ((truckData ?? []) as TruckRow[]).map((truck) => [truck.id, truck.data])
  );
  const stops: TraceMapStop[] = [];
  const seenTripIds = new Set<string>();
  let unresolvedAddressCount = 0;
  for (const stop of rows) {
    if (seenTripIds.has(stop.trip_id)) continue;
    seenTripIds.add(stop.trip_id);

    const truckData = trucks.get(stop.truck_item_id);
    if (!truckData) throw new Error("A scanned trip's truck item could not be found.");

    let coordinates: StopCoords;
    try {
      coordinates = await geocodeAddress(truckData);
    } catch (error) {
      unresolvedAddressCount += 1;
      console.error("Geocoding a scanned truck address failed.", error);
      continue;
    }

    const addressLabel = [truckData.street, truckData.city, truckData.state]
      .filter(Boolean)
      .join(", ");
    stops.push({
      id: `truck-${stop.trip_id}`,
      tripId: stop.trip_id,
      label: truckData.location || truckData.label || addressLabel || "Truck",
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      recordedAt: stop.trip_started_at,
    });
  }
  return { stops, unresolvedAddressCount };
}