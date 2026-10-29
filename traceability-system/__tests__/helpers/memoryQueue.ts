// In-memory stand-in with the same interface as createScanQueue (IndexedDB itself
// is covered in scanQueue.test.ts).
import type { QueuedScan, ScanQueue } from "@/lib/scanQueue";

export function memoryQueue(scans: QueuedScan[] = []): ScanQueue {
  const m = new Map(scans.map((s) => [s.id, s]));
  return {
    enqueue: async (s) => (m.set(s.id, s), s),
    list: async () => [...m.values()],
    count: async () => m.size,
    remove: async (id) => void m.delete(id),
    recordFailure: async (id, msg) => {
      const s = m.get(id);
      if (s) m.set(id, { ...s, attempts: s.attempts + 1, last_error: msg });
    },
  };
}
