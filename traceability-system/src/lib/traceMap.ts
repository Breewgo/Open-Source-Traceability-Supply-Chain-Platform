import { createClient } from '@supabase/supabase-js';

const TRUCK_TYPE_ID = "00000000-0000-0000-0000-0000000000a1"; // temporary hard-coded truck type ID for now; will be replaced with a real value momentarily

const TRUCK_TRACE_SUPABASE_URL = process.env.TRUCK_TRACE_SUPABASE_URL;
const TRUCK_TRACE_SUPABASE_ANON_KEY = process.env.TRUCK_TRACE_SUPABASE_ANON_KEY;

function createTraceClient(){
  if (!TRUCK_TRACE_SUPABASE_URL || !TRUCK_TRACE_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase URL or anon key for truck trace");
  }
  return createClient(TRUCK_TRACE_SUPABASE_URL, TRUCK_TRACE_SUPABASE_ANON_KEY);
}

type truckData = { //this is currently being done through trucks, I would like to change how items are being registered and how the data of the items is being handled. See 11/6/2026 discord messages for more clarification.
  location? : string;
  street?: string;
  city?: string;
  state?: string;
  postal?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
}

export type TraceMapStop = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
};

// Nominatim geocoding
// Resolve saved truck address fields to coordinates on the server before building map stops.
// Cache results and identify this app in requests; respect Nominatim's usage limits.
export async function getTraceMapStops(itemId: string): Promise<TraceMapStop[]> {
  void itemId;
  return [];
}
