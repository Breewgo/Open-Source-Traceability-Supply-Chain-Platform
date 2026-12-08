import type { QueuedRouteSession, QueuedScan, QueuedTrip, QueuedTripStop, ScanQueue } from "./scanQueue";

// Sends queued scans to Supabase and removes each one once the server has it.
//
// Safe to retry: each row is sent with its device-made id as an upsert that ignores
// duplicates (INSERT ... ON CONFLICT (id) DO NOTHING). If a request reached the
// server but the reply was lost, the next sync sends it again and nothing changes.

type SyncError = { code?: string; message: string };
type SyncTable = "route_sessions" | "trips" | "trip_stops" | "scans";
// The one supabase-js call this needs, so tests can pass a small fake.
export type ScansClient = {
  from(table: SyncTable): {
    upsert(
      row: object,
      options: { onConflict: string; ignoreDuplicates: boolean }
    ): PromiseLike<{ error: SyncError | null }>;
    update(row: object): {
      eq(column: string, value: string): PromiseLike<{ error: SyncError | null }>;
    };
  };
};
export type ScanRow = Pick<QueuedScan, "id" | "company_id" | "item_id" | "scanned_by" | "scanned_at" | "trip_stop_id">;
export type SyncResult = { synced: number; failed: number; skipped: boolean; error?: string };

// Only the columns the scans table has; attempts/last_error stay on the device.
export function toRow({ id, company_id, item_id, scanned_by, scanned_at, trip_stop_id }: QueuedScan): ScanRow {
  return { id, company_id, item_id, scanned_by, scanned_at, trip_stop_id: trip_stop_id ?? null };
}

export function toTripRow({
  id,
  route_session_id,
  company_id,
  truck_item_id,
  created_by,
  started_at,
}: QueuedTrip) {
  return { id, route_session_id, company_id, truck_item_id, created_by, started_at };
}

export function toRouteSessionRow({
  id,
  company_id,
  route_item_id,
  created_by,
  started_at,
  finalized_at,
}: QueuedRouteSession) {
  return { id, company_id, route_item_id, created_by, started_at, finalized_at };
}

export function toStopRow({
  id,
  trip_id,
  stop_order,
  label,
  latitude,
  longitude,
  recorded_at,
  created_by,
}: QueuedTripStop) {
  return {
    id,
    trip_id,
    stop_order,
    label,
    latitude: latitude ?? null,
    longitude: longitude ?? null,
    recorded_at,
    created_by,
  };
}

// Postgres/PostgREST errors carry a code (e.g. 42501 RLS, 23503 missing item).
// A lost connection doesn't, so there's no point trying the rest right now.
const isConnectionError = (error: SyncError) => !error.code;

const defaultIsOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

export async function syncScans({
  queue,
  client,
  isOnline = defaultIsOnline,
}: {
  queue: ScanQueue;
  client: ScansClient | null;
  isOnline?: () => boolean;
}): Promise<SyncResult> {
  const result: SyncResult = { synced: 0, failed: 0, skipped: false };
  if (!client || !isOnline()) return { ...result, skipped: true };
  const api = client;

  async function push<T extends { id: string }>(
    table: SyncTable,
    rows: T[],
    map: (row: T) => object,
    ignoreDuplicates: boolean | ((row: T) => boolean) = true,
    removeOnSuccess: (row: T) => boolean = () => true
  ): Promise<boolean> {
    let succeeded = true;
    for (const row of rows) {
      let error: SyncError | null;
      try {
        ({
          error,
        } = await api.from(table).upsert(map(row), {
          onConflict: "id",
          ignoreDuplicates: typeof ignoreDuplicates === "function" ? ignoreDuplicates(row) : ignoreDuplicates,
        }));
      } catch (e) {
        error = { message: e instanceof Error ? e.message : String(e) };
      }

      if (!error) {
        if (removeOnSuccess(row)) await queue.remove(row.id);
        result.synced++;
        continue;
      }
      await queue.recordFailure(row.id, error.message);
      result.failed++;
      succeeded = false;
      if (isConnectionError(error)) return false;
    }
    return succeeded;
  }

  async function finalizeSharedRouteSessions(rows: QueuedRouteSession[]) {
    for (const route of rows) {
      let error: SyncError | null;
      try {
        ({ error } = await api.from("route_sessions")
          .update({ finalized_at: route.finalized_at })
          .eq("id", route.id));
      } catch (cause) {
        error = { message: cause instanceof Error ? cause.message : String(cause) };
      }

      if (!error) {
        await queue.remove(route.id);
        result.synced++;
        continue;
      }
      await queue.recordFailure(route.id, error.message);
      result.failed++;
      if (isConnectionError(error)) return false;
    }
    return true;
  }

  // Keep the route private until all of its dependent rows have reached the server.
  const routeSessions = await queue.listRouteSessions();
  const creatorSessions = routeSessions.filter(
    (route) => (route.queued_by ?? route.created_by) === route.created_by
  );
  const routeSessionsReady = await push(
    "route_sessions",
    creatorSessions,
    (route) => ({ ...toRouteSessionRow(route), finalized_at: null }),
    true,
    () => false
  );
  if (routeSessionsReady) {
    const tripsSynced = await push("trips", await queue.listTrips(), toTripRow);
    if (tripsSynced) {
      const stopsSynced = await push("trip_stops", await queue.listStops(), toStopRow);
      if (stopsSynced) {
        const scansSynced = await push("scans", await queue.list(), toRow);
        if (scansSynced) {
          await push(
            "route_sessions",
            creatorSessions.filter((route) => route.finalized_at !== null),
            toRouteSessionRow,
            false
          );
          await finalizeSharedRouteSessions(routeSessions.filter(
            (route) =>
              route.finalized_at !== null &&
              (route.queued_by ?? route.created_by) !== route.created_by
          ));
        }
      }
    }
  }

  return result;
}

// The online event, the timer and a new scan can all ask for a sync at once.
// Share one run instead of sending the same scans in parallel.
let inFlight: Promise<SyncResult> | null = null;
export function syncScansOnce(options: Parameters<typeof syncScans>[0]): Promise<SyncResult> {
  inFlight ??= syncScans(options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}
