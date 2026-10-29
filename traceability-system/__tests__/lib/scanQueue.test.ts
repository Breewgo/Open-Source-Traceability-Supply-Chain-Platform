/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { addTrace, clearTraces, getTrace } from "../../lib/database.js";
import { newScan, scanQueue } from "@/lib/scanQueue";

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

  it("refuses to queue the same scan twice", async () => {
    const scan = await scanQueue.enqueue(scanAt("2026-10-22T20:00:00Z"));
    await expect(scanQueue.enqueue(scan)).rejects.toBeDefined();
    expect(await scanQueue.count()).toBe(1);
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
