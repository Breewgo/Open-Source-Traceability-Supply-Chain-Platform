export type TraceMapStop = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
};

// Replace this empty loader with the Supabase query when the trace-map schema is ready.
export async function getTraceMapStops(itemId: string): Promise<TraceMapStop[]> {
  void itemId;
  return [];
}
