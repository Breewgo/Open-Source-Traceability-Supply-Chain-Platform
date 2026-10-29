// Runs in Node (PGlite needs it). lib/database.js reads window.indexedDB, which
// fake-indexeddb provides globally; the window shim is added once PGlite has started.
import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { parseItemId } from "@/lib/qr";
import { clearTraces } from "../../lib/database.js";
import { newScan, scanQueue as queue } from "@/lib/scanQueue";
import { syncScans } from "@/lib/syncScans";
import { fetchTrace } from "@/lib/trace";
import { registerItem, traceUrl } from "@/lib/items";
import { COMPANY_ID, EMPLOYEE_ID, TEST_BIN_ID, createDb } from "../helpers/pgdb";
import { pgliteClient } from "../helpers/pgliteClient";

// The walking skeleton end to end, with only the network and browser swapped out:
// QR text → scan queued in IndexedDB → synced (offline first, then online) into the
// real schema with RLS → read back by an anonymous consumer through trace_item().
let db: PGlite;
beforeAll(async () => {
  db = await createDb();
  Object.assign(globalThis, { window: { indexedDB: globalThis.indexedDB } });
  await clearTraces();
}, 30000);
afterAll(async () => {
  delete (globalThis as { window?: unknown }).window;
  await db?.close();
});

it("gets a scan from the employee's phone to the consumer page exactly once", async () => {
  const employee = pgliteClient(db, EMPLOYEE_ID);
  const consumer = pgliteClient(db, null);

  // 1. Employee Field App: the printed QR code holds the consumer URL.
  const itemId = parseItemId(`https://fruit.example.com/trace/${TEST_BIN_ID}`);
  expect(itemId).toBe(TEST_BIN_ID);

  // 2. Offline Data Store: saved on the device while there's no signal.
  const scan = await queue.enqueue(newScan({ itemId: itemId!, userId: EMPLOYEE_ID, companyId: COMPANY_ID }));
  expect(await syncScans({ queue, client: employee, isOnline: () => false })).toMatchObject({ skipped: true });
  expect(await queue.count()).toBe(1);

  // 3–4. Back online: Supabase stores it in the Traceability Database.
  expect(await syncScans({ queue, client: employee, isOnline: () => true })).toMatchObject({ synced: 1, failed: 0 });
  expect(await queue.count()).toBe(0);

  // A retry of the same scan (e.g. the reply was lost) changes nothing.
  await queue.enqueue(scan);
  await syncScans({ queue, client: employee, isOnline: () => true });
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from scans where item_id = $1", [TEST_BIN_ID]);
  expect(rows[0].n).toBe(1);

  // 6. Consumer Web Application: no login, public fields and the scan time only.
  const trace = (await fetchTrace(consumer as never, TEST_BIN_ID))!;
  expect(trace.item_type).toBe("Bin");
  expect(trace.scans).toEqual([{ id: scan.id, scanned_at: expect.any(String) }]);
  expect(new Date(trace.scans[0].scanned_at).toISOString()).toBe(scan.scanned_at);
});

it("leaves a scan for an unknown bin on the device, with the server's reason", async () => {
  const employee = pgliteClient(db, EMPLOYEE_ID);
  const bad = await queue.enqueue(
    newScan({ itemId: "22222222-0000-4000-8000-000000000000", userId: EMPLOYEE_ID, companyId: COMPANY_ID })
  );
  const result = await syncScans({ queue, client: employee, isOnline: () => true });
  expect(result).toMatchObject({ synced: 0, failed: 1 });
  const [kept] = await queue.list();
  expect(kept).toMatchObject({ id: bad.id, attempts: 1 });
  expect(kept.last_error ?? "").toMatch(/row-level security|foreign key/);
});

it("a newly registered item's QR code can be scanned and traced", async () => {
  await clearTraces(); // the previous test leaves its rejected scan queued
  const employee = pgliteClient(db, EMPLOYEE_ID);
  const consumer = pgliteClient(db, null);

  // Register a Bin and print its QR code (#21).
  const id = await registerItem(employee as never, {
    itemTypeId: "00000000-0000-0000-0000-0000000000b1",
    data: { harvest_date: "2026-10-28", weight_lbs: 700 },
    userId: EMPLOYEE_ID,
    companyId: COMPANY_ID,
  });
  const qrText = traceUrl("https://fruit.example.com", id);

  // Scan it, queue it, sync it.
  await queue.enqueue(newScan({ itemId: parseItemId(qrText)!, userId: EMPLOYEE_ID, companyId: COMPANY_ID }));
  expect(await syncScans({ queue, client: employee as never, isOnline: () => true })).toMatchObject({ synced: 1, failed: 0 });

  // The consumer opens the same URL (#18): public Harvest Date only, and the scan.
  const trace = (await fetchTrace(consumer as never, id))!;
  expect(trace.details).toEqual([{ label: "Harvest Date", value: "2026-10-28" }]);
  expect(trace.scans).toHaveLength(1);
});
