/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { clearTraces } from "../../lib/database.js";
import { newRouteSession, newScan, newTrip, newTripStop, scanQueue as queue, type QueuedScan } from "@/lib/scanQueue";
import { syncScans, syncScansOnce, toRow, toTripRow, toRouteSessionRow } from "@/lib/syncScans";
import { fakeSupabase } from "../helpers/fakeSupabase";

const online = () => true;
const offline = () => false;
const NETWORK_ERROR = { message: "TypeError: Failed to fetch" }; // supabase-js: no code
const RLS_ERROR = { code: "42501", message: "new row violates row-level security policy" };

const queueScans = async (count: number) => {
  const scans: QueuedScan[] = [];
  for (let i = 0; i < count; i++) {
    const s = newScan({ itemId: `item-${i}`, userId: "user-1", companyId: "co-1", now: new Date(Date.UTC(2026, 9, 22, 20, i)) });
    scans.push(await queue.enqueue(s));
  }
  return scans;
};

beforeEach(() => clearTraces());

describe("toRow", () => {
  it("sends only the scans table's columns", () => {
    const scan = newScan({ itemId: "i", userId: "u", companyId: "c", tripStopId: "stop-1" });
    const row = toRow({ ...scan, attempts: 3, last_error: "x" });
    expect(Object.keys(row).sort()).toEqual(
      ["company_id", "id", "item_id", "scanned_at", "scanned_by", "trip_stop_id"]
    );
    expect(row.trip_stop_id).toBe("stop-1");
  });
});

it("includes the route session on synced trips", () => {
  const trip = newTrip({
    truckItemId: "truck-1",
    userId: "user-1",
    companyId: "co-1",
    routeSessionId: "route-1",
  });

  expect(toTripRow(trip)).toEqual({
    id: trip.id,
    route_session_id: "route-1",
    company_id: "co-1",
    truck_item_id: "truck-1",
    created_by: "user-1",
    started_at: trip.started_at,
  });
});

it("syncs a route session's Route item but omits device-only queue ownership", () => {
  const route = {
    ...newRouteSession({
      userId: "user-1",
      companyId: "co-1",
      routeItemId: "route-item-1",
      now: new Date("2026-10-22T20:00:00Z"),
    }),
    queued_by: "user-2",
  };

  expect(toRouteSessionRow(route)).toEqual({
    id: route.id,
    company_id: "co-1",
    route_item_id: "route-item-1",
    created_by: "user-1",
    started_at: "2026-10-22T20:00:00.000Z",
    finalized_at: null,
  });
});

describe("syncScans", () => {
  it("keeps active route sessions local and uploads finalization after their stops and scans", async () => {
    const route = newRouteSession({ userId: "user-1", companyId: "co-1", routeItemId: "route-item-1" });
    const trip = newTrip({
      truckItemId: "truck-1",
      userId: "user-1",
      companyId: "co-1",
      routeSessionId: route.id,
    });
    const stop = newTripStop({ tripId: trip.id, order: 1, label: "Farm", userId: "user-1" });
    const scan = newScan({
      itemId: "bin-1",
      userId: "user-1",
      companyId: "co-1",
      tripStopId: stop.id,
    });
    await queue.enqueueRouteSession(route);
    await queue.enqueueTrip(trip);
    await queue.enqueueStop(stop);
    await queue.enqueue(scan);
    const client = fakeSupabase();

    await syncScans({ queue, client, isOnline: online });

    expect(client.calls.map((call) => call.table)).toEqual([
      "route_sessions",
      "trips",
      "trip_stops",
      "scans",
    ]);
    expect(client.calls[0].options).toEqual({ onConflict: "id", ignoreDuplicates: true });
    expect(await queue.listRouteSessions()).toHaveLength(1);
    expect(await queue.listTrips()).toHaveLength(0);

    const finalizedAt = new Date().toISOString();
    await queue.finalizeRouteSession(route.id, finalizedAt);
    await syncScans({ queue, client, isOnline: online });

    expect(client.calls[4]).toMatchObject({
      table: "route_sessions",
      row: { id: route.id, finalized_at: null },
      options: { onConflict: "id", ignoreDuplicates: true },
    });
    expect(client.calls[5]).toMatchObject({
      table: "route_sessions",
      row: { id: route.id, finalized_at: finalizedAt },
      options: { onConflict: "id", ignoreDuplicates: false },
    });
    expect(await queue.listRouteSessions()).toHaveLength(0);
  });

  it("syncs coworker trips and finalizes an existing shared session without reinserting it", async () => {
    const route = {
      ...newRouteSession({ userId: "user-1", companyId: "co-1", routeItemId: "route-item-1" }),
      queued_by: "user-2",
    };
    const trip = newTrip({
      truckItemId: "truck-1",
      userId: "user-2",
      companyId: "co-1",
      routeSessionId: route.id,
    });
    const stop = newTripStop({ tripId: trip.id, order: 1, label: "Farm", userId: "user-2" });
    const scan = newScan({
      itemId: "bin-1",
      userId: "user-2",
      companyId: "co-1",
      tripStopId: stop.id,
    });
    await queue.enqueueRouteSession(route);
    await queue.enqueueTrip(trip);
    await queue.enqueueStop(stop);
    await queue.enqueue(scan);
    const finalizedAt = new Date().toISOString();
    await queue.finalizeRouteSession(route.id, finalizedAt);
    const client = fakeSupabase();
    client.rows.set(route.id, toRouteSessionRow(route));

    await syncScans({ queue, client, isOnline: online });

    expect(client.calls.map(({ table, operation }) => [table, operation])).toEqual([
      ["trips", "upsert"],
      ["trip_stops", "upsert"],
      ["scans", "upsert"],
      ["route_sessions", "update"],
    ]);
    expect(client.calls.at(-1)?.row).toMatchObject({ id: route.id, finalized_at: finalizedAt });
    expect(client.rows.get(route.id)).toMatchObject({ finalized_at: finalizedAt, created_by: "user-1" });
    expect(await queue.listRouteSessions()).toHaveLength(0);
  });

  it("keeps a finalized route unpublished when trip upload loses its connection", async () => {
    const route = newRouteSession({ userId: "user-1", companyId: "co-1", routeItemId: "route-item-1" });
    const trip = newTrip({
      truckItemId: "truck-1",
      userId: "user-1",
      companyId: "co-1",
      routeSessionId: route.id,
    });
    const stop = newTripStop({ tripId: trip.id, order: 1, label: "Farm", userId: "user-1" });
    const scan = newScan({
      itemId: "bin-1",
      userId: "user-1",
      companyId: "co-1",
      tripStopId: stop.id,
    });
    await queue.enqueueRouteSession(route);
    await queue.enqueueTrip(trip);
    await queue.enqueueStop(stop);
    await queue.enqueue(scan);
    const finalizedAt = new Date().toISOString();
    await queue.finalizeRouteSession(route.id, finalizedAt);

    let dropConnection = true;
    const client = fakeSupabase({
      respond: (_row, call) => {
        if (call === 2 && dropConnection) {
          dropConnection = false;
          return NETWORK_ERROR;
        }
        return null;
      },
    });

    const firstSync = await syncScans({ queue, client, isOnline: online });

    expect(firstSync.failed).toBe(1);
    expect(client.calls.map((call) => call.table)).toEqual(["route_sessions", "trips"]);
    expect(client.rows.get(route.id)).toMatchObject({ finalized_at: null });
    expect(await queue.listRouteSessions()).toHaveLength(1);

    await syncScans({ queue, client, isOnline: online });

    expect(client.calls.slice(2).map((call) => call.table)).toEqual([
      "route_sessions",
      "trips",
      "trip_stops",
      "scans",
      "route_sessions",
    ]);
    expect(client.calls[6].row).toMatchObject({ id: route.id, finalized_at: finalizedAt });
    expect(client.rows.get(route.id)).toMatchObject({ finalized_at: finalizedAt });
    expect(await queue.listRouteSessions()).toHaveLength(0);
  });

  it("uploads the trip and stops before scans that reference them", async () => {
    const trip = newTrip({ truckItemId: "truck-1", userId: "user-1", companyId: "co-1" });
    const stop = newTripStop({
      tripId: trip.id,
      order: 1,
      label: "Farm",
      latitude: 38.5,
      longitude: -121.4,
      userId: "user-1",
    });
    const scan = newScan({
      itemId: "bin-1",
      userId: "user-1",
      companyId: "co-1",
      tripStopId: stop.id,
    });
    await queue.enqueueTrip(trip);
    await queue.enqueueStop(stop);
    await queue.enqueue(scan);
    const client = fakeSupabase();

    const result = await syncScans({ queue, client, isOnline: online });

    expect(result).toEqual({ synced: 3, failed: 0, skipped: false });
    expect(client.calls.map((call) => call.table)).toEqual(["trips", "trip_stops", "scans"]);
    expect(client.calls[1].row).toMatchObject({
      label: "Farm",
      latitude: 38.5,
      longitude: -121.4,
    });
    expect(client.calls[2].row).toMatchObject({ id: scan.id, trip_stop_id: stop.id });
  });

  it("uploads every queued scan with its device id and empties the queue", async () => {
    const scans = await queueScans(3);
    const client = fakeSupabase();

    const result = await syncScans({ queue, client, isOnline: online });

    expect(result).toEqual({ synced: 3, failed: 0, skipped: false });
    expect(await queue.count()).toBe(0);
    expect([...client.rows.keys()]).toEqual(scans.map((s) => s.id));
    for (const call of client.calls) {
      expect(call.table).toBe("scans");
      expect(call.options).toEqual({ onConflict: "id", ignoreDuplicates: true });
    }
  });

  it("does nothing while offline and keeps the scans queued", async () => {
    await queueScans(2);
    const client = fakeSupabase();
    const result = await syncScans({ queue, client, isOnline: offline });
    expect(result.skipped).toBe(true);
    expect(client.calls).toHaveLength(0);
    expect(await queue.count()).toBe(2);
  });

  it("keeps a scan and stops when the connection drops mid-sync", async () => {
    const [first, second, third] = await queueScans(3);
    const client = fakeSupabase({ respond: (_row: unknown, call: number) => (call === 2 ? NETWORK_ERROR : null) });

    const result = await syncScans({ queue, client, isOnline: online });

    expect(result).toEqual({ synced: 1, failed: 1, skipped: false });
    expect(client.calls.map((c) => c.row.id)).toEqual([first.id, second.id]); // third not tried
    const left = await queue.list();
    expect(left.map((s) => s.id)).toEqual([second.id, third.id]);
    expect(left[0]).toMatchObject({ attempts: 1, last_error: NETWORK_ERROR.message });
  });

  it("treats a thrown fetch error like a dropped connection", async () => {
    await queueScans(1);
    const client = fakeSupabase({
      respond: () => {
        throw new Error("Load failed");
      },
    });
    const result = await syncScans({ queue, client, isOnline: online });
    expect(result.failed).toBe(1);
    expect((await queue.list())[0].last_error).toBe("Load failed");
  });

  it("keeps going past a scan the server rejects, and keeps the rejected one", async () => {
    const [bad, good] = await queueScans(2);
    const client = fakeSupabase({ respond: (row: { id: string }) => (row.id === bad.id ? RLS_ERROR : null) });

    const result = await syncScans({ queue, client, isOnline: online });

    expect(result).toEqual({ synced: 1, failed: 1, skipped: false });
    expect(client.rows.has(good.id)).toBe(true);
    expect((await queue.list()).map((s) => s.id)).toEqual([bad.id]);
  });

  it("never creates a duplicate row when a saved scan's reply was lost and it is retried", async () => {
    const [scan] = await queueScans(1);
    let lose = true;
    const client = fakeSupabase({
      respond: () => {
        if (!lose) return null;
        lose = false;
        return { storeThenError: NETWORK_ERROR };
      },
    });

    await syncScans({ queue, client, isOnline: online }); // saved on server, reply lost
    expect(await queue.count()).toBe(1);

    const retry = await syncScans({ queue, client, isOnline: online });

    expect(retry.synced).toBe(1);
    expect(client.calls.map((c) => c.row.id)).toEqual([scan.id, scan.id]);
    expect(client.rows.size).toBe(1);
    expect(await queue.count()).toBe(0);
  });

  it("is skipped when Supabase isn't configured", async () => {
    await queueScans(1);
    expect((await syncScans({ queue, client: null, isOnline: online })).skipped).toBe(true);
  });
});

describe("syncScansOnce", () => {
  it("shares one run between overlapping triggers", async () => {
    await queueScans(2);
    const client = fakeSupabase();
    const [a, b] = await Promise.all([
      syncScansOnce({ queue, client, isOnline: online }),
      syncScansOnce({ queue, client, isOnline: online }),
    ]);
    expect(a).toBe(b);
    expect(client.calls).toHaveLength(2); // each scan sent once, not twice
  });
});
