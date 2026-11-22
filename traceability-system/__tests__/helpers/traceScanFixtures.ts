import { newTraceScanDraft, updateBatchItems, type ScannedItem, type ScanScope } from "@/lib/traceScanDrafts";
import { harvest, CHILD_ID, CHILD_TYPE, PARENT_ID, PARENT_TYPE } from "./traceFixtures";
import type { LinkQueue, QueuedLink } from "@/lib/linkQueue";

export const scope = { userId: "user-1", companyId: "company-1" };
export const scanned = (id = CHILD_ID, typeName = "Bin", typeId = CHILD_TYPE): ScannedItem =>
  ({ id, typeName, typeId, verified: true, scannedAt: "2026-11-01T18:15:00.000Z" });
export function batchDraft(owner: ScanScope = scope) {
  return updateBatchItems(newTraceScanDraft(owner, harvest), scanned(PARENT_ID, "Field", PARENT_TYPE), [scanned()]);
}
export const queued = (over: Partial<QueuedLink> = {}): QueuedLink => {
  const batch = batchDraft();
  return { ...scope, id: batch.link.link_id, kind: "queued-link", batch, status: "pending", attempts: 0, last_error: null, ...over };
};
export function memoryLinkQueue(initial: QueuedLink[] = []): LinkQueue {
  const records = new Map(initial.map((record) => [record.id, structuredClone(record)]));
  return { scope,
    enqueue: jest.fn(async () => { throw new Error("Use real storage for enqueue tests."); }),
    list: jest.fn(async () => [...records.values()]),
    remove: jest.fn(async (id) => { records.delete(id); }),
    recordFailure: jest.fn(async (id, message, blocked) => {
      const record = records.get(id)!;
      records.set(id, { ...record, last_error: message, attempts: record.attempts + 1, status: blocked ? "blocked" : "pending" });
    }),
    retry: jest.fn(async (id) => { const record = records.get(id)!; records.set(id, { ...record, status: "pending", last_error: null }); }),
  };
}
