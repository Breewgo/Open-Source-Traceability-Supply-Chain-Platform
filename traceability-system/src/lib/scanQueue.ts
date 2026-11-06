import { Rowdies } from "next/font/google/index.js";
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
  trip_stop_id: string | null;
};

export type QueuedTrip = {
  id: string;
  company_id: string;
  truck_item_id: string;
  created_by: string;
  started_at: string;
  attempts: number;
  last_error: string | null;
}

export type QueuedTripStop = {
  id: string;
  trip_id: string;
  stop_order: number;
  label: string;
  latitude: number;
  longitude: number;
  recorded_at: string;
  created_by: string;
  attempts: number;
  last_error: string | null;
}

export type ScanQueue = {
  enqueue(scan: QueuedScan): Promise<QueuedScan>;
  enqueueTrip(trip: QueuedTrip): Promise<QueuedTrip>;
  enqueueStop(stop: QueuedTripStop): Promise<QueuedTripStop>;
  list(): Promise<QueuedScan[]>;
  listTrips(): Promise<QueuedTrip[]>;
  listStops(): Promise<QueuedTripStop[]>;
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
  tripStopId = null,
  now = new Date(),
}: {
  itemId: string;
  userId: string;
  companyId: string;
  tripStopId?: string | null;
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
    trip_stop_id: tripStopId,
  };
}

export function newTrip({
  truckItemId,
  userId,
  companyId,
  now = new Date(),
}: {
  truckItemId: string;
  userId: string;
  companyId: string;
  now?: Date;
}): QueuedTrip {
  return {
    id: newId(),
    company_id: companyId,
    truck_item_id: truckItemId,
    created_by: userId,
    started_at: now.toISOString(),
    attempts: 0,
    last_error: null,
  };
}

export function newTripStop({
  tripId,
  stopOrder,
  label,
  latitude,
  longitude,
  userId,
  now = new Date(),
}: { 
  tripId: string;
  stopOrder: number;
  label: string;
  latitude: number;
  longitude: number;
  userId: string;
  now?: Date;
}): QueuedTripStop {
  return {
    id: newId(),
    trip_id: tripId,
    stop_order: stopOrder,
    label,
    latitude,
    longitude,
    recorded_at: now.toISOString(),
    created_by: userId,
    attempts: 0,
    last_error: null,
  };
}

const isScan = (t: unknown): t is QueuedScan =>
  typeof t === "object" && t !== null && "item_id" in t && "scanned_at" in t;
const isTrip = (t: unknown): t is QueuedTrip =>
  typeof t === "object" && t !== null && "truck_item_id" in t && "started_at" in t;
const isStop = (t: unknown): t is QueuedTripStop =>
  typeof t === "object" && t !== null && "trip_id" in t && "stop_order" in t;

const isDuplicate = (e: unknown) => (e as { name?: string } | null)?.name === "ConstraintError";

async function save<T extends { id: string }>(row: T): Promise<T> {
  try {
    await addTrace(row);
    return row;
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    return ((await getTrace(row.id)) as T | undefined) ?? row;
  }

// The queue on top of lib/database.js. With a userId it only shows that user's
// scans, so whoever signs in next on a shared phone can't see or send the last
// person's scans; theirs stay on the device and sync when they sign in again.
function createScanQueue(userId?: string): ScanQueue {
  return {
    enqueue: (scan) => save(scan),
    enqueueTrip: (trip) => save(trip),
    enqueueStop: (stop) => save(stop),

    async list() {
      const all = ((await listTraces()) as unknown[]).filter(isScan);
      const mine = userId ? all.filter((s) => s.scanned_by === userId) : all;
      return mine.sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
    },

    async listTrips() {
      const all = ((await listTraces()) as unknown[]).filter(isTrip);
      const mine = userId ? all.filter((t) => t.created_by === userId) : all;
      return mine.sort((a, b) => a.started_at.localeCompare(b.started_at));
    },

    async listStops() {
      const all = ((await listTraces()) as unknown[]).filter(isStop);
      const mine = userId ? all.filter((s) => s.created_by === userId) : all;
      return mine.sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
    },

    async count() {
      const [scans, trips, stops] = await Promise.all([this.list(), this.listTrips(), this.listStops()]);
      return scans.length + trips.length + stops.length;
    },

    async remove(id) {
      await removeTrace(id);
    },

    async recordFailure(id, message) {
      const trace = (await getTrace(id)) as QueuedScan | undefined;
      if (trace) await updateTrace({ ...trace, attempts: trace.attempts + 1, last_error: message });
    }

}

// Every scan on the device, whoever made it.
export const scanQueue: ScanQueue = createScanQueue();

// Only the signed-in user's scans. The employee app uses this one.
export const scanQueueFor = (userId: string): ScanQueue => createScanQueue(userId);
