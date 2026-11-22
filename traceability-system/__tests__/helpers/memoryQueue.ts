// In-memory stand-in with the same interface as createScanQueue (IndexedDB itself
// is covered in scanQueue.test.ts).
import type { QueuedRouteSession, QueuedScan, QueuedTrip, QueuedTripStop, ScanQueue } from "@/lib/scanQueue";

export function memoryQueue(scans: QueuedScan[] = []): ScanQueue {
  const m = new Map<string, QueuedRouteSession | QueuedScan | QueuedTrip | QueuedTripStop>(
    scans.map((s) => [s.id, s])
  );
  const isScan = (row: QueuedRouteSession | QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedScan => "item_id" in row;
  const isTrip = (row: QueuedRouteSession | QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedTrip => "truck_item_id" in row;
  const isStop = (row: QueuedRouteSession | QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedTripStop => "stop_order" in row;
  const isRoute = (row: QueuedRouteSession | QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedRouteSession =>
    "finalized_at" in row;
  return {
    enqueue: async (s) => (m.set(s.id, s), s),
    enqueueRouteSession: async (route) => (m.set(route.id, route), route),
    finalizeRouteSession: async (id, finalizedAt) => {
      const route = m.get(id);
      if (!route || !isRoute(route)) throw new Error("Missing route.");
      const finalized = { ...route, finalized_at: finalizedAt };
      m.set(id, finalized);
      return finalized;
    },
    enqueueTrip: async (trip) => (m.set(trip.id, trip), trip),
    enqueueStop: async (stop) => (m.set(stop.id, stop), stop),
    list: async () => [...m.values()].filter(isScan),
    listRouteSessions: async () => [...m.values()].filter(isRoute),
    listTrips: async () => [...m.values()].filter(isTrip),
    listStops: async () => [...m.values()].filter(isStop),
    count: async () => m.size,
    remove: async (id) => void m.delete(id),
    recordFailure: async (id, msg) => {
      const s = m.get(id);
      if (s) m.set(id, { ...s, attempts: s.attempts + 1, last_error: msg });
    },
  };
}
