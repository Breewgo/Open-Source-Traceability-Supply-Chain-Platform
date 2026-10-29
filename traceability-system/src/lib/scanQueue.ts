import { addTrace, getTrace, listTraces, removeTrace, updateTrace } from "../../lib/database.js";
import { newId } from "./uuid";

// Offline Data Store (ADR-004): every scan is saved on the device first, in the
// IndexedDB "traces" store from lib/database.js, and stays there until Supabase has it.

export type QueuedScan = {
  id: string;
  item_id: string;
  scanned_by: string;
  company_id: string;
  scanned_at: string;
  attempts: number;
  last_error: string | null;
};

export type ScanQueue = {
  enqueue(scan: QueuedScan): Promise<QueuedScan>;
  list(): Promise<QueuedScan[]>;
  count(): Promise<number>;
  remove(id: string): Promise<void>;
  recordFailure(id: string, message: string): Promise<void>;
};

// A new scan, ready to queue. The id is made here, on the device, and is the
// primary key in Postgres too, so syncing it twice can't create two rows.
export function newScan({
  itemId,
  userId,
  companyId,
  now = new Date(),
}: {
  itemId: string;
  userId: string;
  companyId: string;
  now?: Date;
}): QueuedScan {
  return {
    id: newId(),
    item_id: itemId,
    scanned_by: userId,
    company_id: companyId,
    scanned_at: now.toISOString(),
    attempts: 0,
    last_error: null,
  };
}

const isScan = (t: unknown): t is QueuedScan =>
  typeof t === "object" && t !== null && "item_id" in t && "scanned_at" in t;

// The app's queue, on top of lib/database.js.
export const scanQueue: ScanQueue = {
  async enqueue(scan) {
    await addTrace(scan);
    return scan;
  },
  // Oldest scan first, so they reach the server in the order they happened.
  async list() {
    const all = ((await listTraces()) as unknown[]).filter(isScan);
    return all.sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
  },
  async count() {
    return (await this.list()).length;
  },
  async remove(id) {
    await removeTrace(id);
  },
  async recordFailure(id, message) {
    const scan = (await getTrace(id)) as QueuedScan | undefined;
    if (scan) await updateTrace({ ...scan, attempts: scan.attempts + 1, last_error: message });
  },
};
