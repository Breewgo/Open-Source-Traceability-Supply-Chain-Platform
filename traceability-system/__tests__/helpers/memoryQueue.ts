// In-memory stand-in with the same interface as createScanQueue (IndexedDB itself
// is covered in scanQueue.test.ts).
import type { QueuedScan, QueuedTrip, QueuedTripStop, ScanQueue } from "@/lib/scanQueue";

export function memoryQueue(scans: QueuedScan[] = []): ScanQueue {
  const m = new Map<string, QueuedScan | QueuedTrip | QueuedTripStop>(
    scans.map((s) => [s.id, s])
  );
  const isScan = (row: QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedScan => "item_id" in row;
  const isTrip = (row: QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedTrip => "truck_item_id" in row;
  const isStop = (row: QueuedScan | QueuedTrip | QueuedTripStop): row is QueuedTripStop => "stop_order" in row;
  return {
    enqueue: async (s) => (m.set(s.id, s), s),
    enqueueTrip: async (trip) => (m.set(trip.id, trip), trip),
    enqueueStop: async (stop) => (m.set(stop.id, stop), stop),
    list: async () => [...m.values()].filter(isScan),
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
