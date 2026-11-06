import { createClient } from '@supabase/supabase-js';
import { Coords } from 'leaflet';

const TRUCK_TYPE_ID = "00000000-0000-0000-0000-0000000000a1"; // temporary hard-coded truck type ID for now; will be replaced with a real value momentarily

export type TraceMapStop = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
};

type AddressData = { //this is currently being done through trucks, I would like to change how items are being registered and how the data of the items is being handled. See 11/6/2026 discord messages for more clarification.
  street?: string;
  city?: string;
  state?: string;
  postal?: string;
  country?: string;
}

type StopCoords = {
  latitude: number;
  longitude: number;
}

const TRUCK_TRACE_SUPABASE_URL = process.env.TRUCK_TRACE_SUPABASE_URL;
const TRUCK_TRACE_SUPABASE_ANON_KEY = process.env.TRUCK_TRACE_SUPABASE_ANON_KEY;

function createTraceClient(){
  if (!TRUCK_TRACE_SUPABASE_URL || !TRUCK_TRACE_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase URL or anon key for truck trace");
  }
  return createClient(TRUCK_TRACE_SUPABASE_URL, TRUCK_TRACE_SUPABASE_ANON_KEY);
}

//geocoding aka getting longitude and latitude from an address
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_USER_AGENT = "Traceability System (https://github.com/cse120-ucm/F26-CSE-407)";
const MIN_REQUEST_INTERVAL = 1500; // nominatim's usage policy requests that queries happen no more than once per second. I added an additional .5 as a buffer, could realistically go down to .1 but for testing sake is .5.

const cache: Map<string, Promise<StopCoords | null>> = new Map();

let queue: Promise<void> = Promise.resolve();

function rateLimited<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(() => fn());
  queue = result.then(() => new Promise((resolve) => setTimeout(resolve, MIN_REQUEST_INTERVAL)));
  return result;
}

function cacheKey(a: AddressData) {
  return [a.street, a.city, a.state, a.postal, a.country].map((v) => v?.toLowerCase() ?? "").join("|");
}

async function geocodeCoords(a: AddressData): Promise<StopCoords | null> { // null causes it to bug out here???
  const url = new URL(NOMINATIM_URL);

  //This inserts the address into the nominatim website
  if(a.street) url.searchParams.set("street", a.street);
  if(a.city) url.searchParams.set("city", a.city);
  if(a.state) url.searchParams.set("state", a.state);
  if(a.postal) url.searchParams.set("postalcode", a.postal);
  if(a.country) url.searchParams.set("country", a.country);
  
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");

  const respo = await fetch(url, {
    headers: { "User-Agent": NOMINATIM_USER_AGENT },
    next: { revalidate: 60 * 60 * 24 * 7 }, //seconds, minutes, hours, days -> revalidates every week
  });

  if (!respo.ok) { throw new Error(`Nominatim returned HTTP ${respo.status}.`); }
  

  const results: Array<{ lat: string; lon: string }> = await respo.json(); 
    if (results.length === 0) {return null;}

    const latitude = parseFloat(results[0].lat);
    const longitude = parseFloat(results[0].lon);
    
    if (isNaN(latitude) || isNaN(longitude)) return null;
    
    return { latitude, longitude };
}


export function geocodeAddress(a: AddressData): Promise<StopCoords | null> {
  const key = cacheKey(a);

  let hit = cache.get(key);
  if(!hit){
    hit = rateLimited(() => geocodeCoords(a)).catch(err => {
      cache.delete(key);
      console.error("Geocoding failed for address:", a, err);
      return null;
    });
    cache.set(key, hit);
  }
  return hit;
}

export async function mapStops(itemID: string): Promise<TraceMapStop[]> {
  const client = createTraceClient();

  const { data: truck, error} = await client
    .from("items")
    .select("id, data, item_types!inner(name)")
    .eq("id", itemID)
    .eq("item_types.name", "Truck")
    .maybeSingle();

  if (error || !truck) {return [];}

  const d = (truck.data ?? {}) as Record<string, string | undefined>;

  const coordinates = await geocodeAddress({
    street: d.street,
    city: d.city,
    state: d.state,
    postal: d.postal,
    country: d.country,
  });

  if (!coordinates) {return [];}

  return [{
    id: truck.id,
    label: truck.data?.label ?? "Location",
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
  }];

}