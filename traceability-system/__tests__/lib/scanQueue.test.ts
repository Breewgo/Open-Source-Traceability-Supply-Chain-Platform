/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { addTrace, clearTraces, getTrace } from "../../lib/database.js";
import { newRouteSession, newScan, scanQueue, scanQueueFor } from "@/lib/scanQueue";

const scanAt = (iso: string) => newScan({ itemId: "item-1", userId: "user-1", companyId: "co-1", now: new Date(iso) });

beforeEach(() => clearTraces());

describe("newScan", () => {
  it("makes a queue entry with a device-generated id", () => {
    const scan = scanAt("2026-10-22T20:00:00Z");
    expect(scan).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      item_id: "item-1",
      scanned_by: "user-1",
      company_id: "co-1",
      scanned_at: "2026-10-22T20:00:00.000Z",
      attempts: 0,
      last_error: null,
      trip_stop_id: null,
    });
  });
});

describe("scan queue (on lib/database.js)", () => {
  it("saves scans in IndexedDB and lists them oldest first", async () => {
    const later = await scanQueue.enqueue(scanAt("2026-10-22T20:05:00Z"));
    const earlier = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    expect((await scanQueue.list()).map((s) => s.id)).toEqual([earlier.id, later.id]);
    expect(await scanQueue.count()).toBe(2);
    expect(await getTrace(later.id)).toEqual(later);
  });

  it("ignores other records in the traces store", async () => {
    await addTrace({ id: "not-a-scan", productId: "p-1" });
    const scan = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    expect((await scanQueue.list()).map((s) => s.id)).toEqual([scan.id]);
  });

  it("keeps one copy when the same scan is saved twice (a retried Proceed)", async () => {
    const scan = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    await scanQueue.recordFailure(scan.id, "offline");
    await expect(scanQueue.enqueue(scan)).resolves.toMatchObject({ id: scan.id, attempts: 1 });
    expect(await scanQueue.count()).toBe(1);
  });

  it("shows each user only their own scans on a shared phone", async () => {
    const mine = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    const theirs = await scanQueue.enqueue(
      newScan({ itemId: "item-1", userId: "user-2", companyId: "co-1", now: new Date("2026-10-22T20:01:00Z") })
    );
    expect((await scanQueueFor("user-1").list()).map((s) => s.id)).toEqual([mine.id]);
    expect((await scanQueueFor("user-2").list()).map((s) => s.id)).toEqual([theirs.id]);
    expect(await scanQueueFor("user-3").count()).toBe(0);
    expect(await scanQueue.count()).toBe(2); // nobody's scans are thrown away
  });

  it("lets a coworker queue finalization for a shared route session", async () => {
    const shared = { ...newRouteSession({ userId: "user-1", companyId: "co-1", routeItemId: "route-item" }), queued_by: "user-2" };
    await scanQueue.enqueueRouteSession(shared);

    expect(await scanQueueFor("user-1").listRouteSessions()).toHaveLength(0);
    expect(await scanQueueFor("user-2").listRouteSessions()).toEqual([shared]);
  });

  it("still reports other storage errors", async () => {
    await expect(scanQueue.enqueue({ ...scanAt("2026-10-22T20:00:00Z"), id: undefined as unknown as string })).rejects.toBeDefined();
  });

  it("removes a scan once it has synced", async () => {
    const a = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    const b = await scanQueue.enqueue(scanAt("2026-10-22T20:01:00Z"));
    await scanQueue.remove(a.id);
    expect((await scanQueue.list()).map((s) => s.id)).toEqual([b.id]);
  });

  it("counts failed attempts and keeps the last error", async () => {
    const scan = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    await scanQueue.recordFailure(scan.id, "Failed to fetch");
    await scanQueue.recordFailure(scan.id, "timeout");
    expect((await scanQueue.list())[0]).toMatchObject({ id: scan.id, attempts: 2, last_error: "timeout" });
  });

  it("ignores a failure for a scan that is already gone", async () => {
    await expect(scanQueue.recordFailure("missing", "x")).resolves.toBeUndefined();
    expect(await scanQueue.count()).toBe(0);
  });
});
