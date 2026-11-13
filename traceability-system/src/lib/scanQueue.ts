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
};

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
};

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
  order,
  label,
  latitude,
  longitude,
  userId,
  now = new Date(),
}: {
  tripId: string;
  order: number;
  label: string;
  latitude: number;
  longitude: number;
  userId: string;
  now?: Date;
}): QueuedTripStop {
  return {
    id: newId(),
    trip_id: tripId,
    stop_order: order,
    label,
    latitude,
    longitude,
    recorded_at: now.toISOString(),
    created_by: userId,
    attempts: 0,
    last_error: null,
  };
}

const isObject = (t: unknown): t is Record<string, unknown> => typeof t === "object" && t !== null;
const isScan = (t: unknown): t is QueuedScan => isObject(t) && "item_id" in t && "scanned_at" in t;
const isTrip = (t: unknown): t is QueuedTrip => isObject(t) && "truck_item_id" in t && "started_at" in t;
const isStop = (t: unknown): t is QueuedTripStop => isObject(t) && "trip_id" in t && "stop_order" in t;

const isDuplicate = (e: unknown) => (e as { name?: string } | null)?.name === "ConstraintError";

// Saving the same row again (a retry) keeps the one already saved.
async function save<T extends { id: string }>(row: T): Promise<T> {
  try {
    await addTrace(row);
    return row;
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    return ((await getTrace(row.id)) as T | undefined) ?? row;
  }
}

function createScanQueue(userId?: string): ScanQueue {
  const all = async () => (await listTraces()) as unknown[];
  return {
    enqueue: (scan) => save(scan),
    enqueueTrip: (trip) => save(trip),
    enqueueStop: (stop) => save(stop),
    async list() {
      const scans = (await all()).filter(isScan);
      const mine = userId ? scans.filter((s) => s.scanned_by === userId) : scans;
      return mine.sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
    },
    async listTrips() {
      const trips = (await all()).filter(isTrip);
      const mine = userId ? trips.filter((t) => t.created_by === userId) : trips;
      return mine.sort((a, b) => a.started_at.localeCompare(b.started_at));
    },
    async listStops() {
      const stops = (await all()).filter(isStop);
      const mine = userId ? stops.filter((s) => s.created_by === userId) : stops;
      return mine.sort((a, b) => a.recorded_at.localeCompare(b.recorded_at) || a.stop_order - b.stop_order);
    },
    async count() {
      return (await this.list()).length + (await this.listTrips()).length + (await this.listStops()).length;
    },
    async remove(id) {
      await removeTrace(id);
    },
    async recordFailure(id, message) {
      const row = (await getTrace(id)) as { attempts: number } | undefined;
      if (row) await updateTrace({ ...row, attempts: row.attempts + 1, last_error: message });
    },
  };
}

export const scanQueue: ScanQueue = createScanQueue();
export const scanQueueFor = (userId: string): ScanQueue => createScanQueue(userId);