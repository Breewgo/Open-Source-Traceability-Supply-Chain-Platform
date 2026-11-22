/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clearTraces } from "../../lib/database.js";
import { lookupScannedItem, readScanCatalog, refreshScanCatalog } from "@/lib/scanCatalog";
import { harvest, CHILD_ID, CHILD_TYPE } from "../helpers/traceFixtures";
import { scope } from "../helpers/traceScanFixtures";

function fake() {
  const result = { data: { id: CHILD_ID, item_type_id: CHILD_TYPE }, error: null as { code?: string; message: string } | null };
  const maybeSingle = jest.fn(async () => result);
  const eq = jest.fn(() => ({ maybeSingle }));
  const order = jest.fn(async () => ({ data: [], error: null }));
  const select = jest.fn(() => ({ eq, order }));
  const rpc = jest.fn(async () => ({ data: [harvest], error: null }));
  return { client: { rpc, from: jest.fn(() => ({ select })) } as unknown as SupabaseClient, result, select, eq };
}
const expected = { id: CHILD_TYPE, name: "Bin" };
beforeEach(() => clearTraces());

it("caches definitions/locations per user and company", async () => {
  const { client } = fake();
  expect(await readScanCatalog(scope)).toBeNull();
  const catalog = await refreshScanCatalog(client, scope);
  expect(catalog).toEqual({ types: [harvest], locations: [] });
  expect(await readScanCatalog(scope)).toEqual(catalog);
  expect(await readScanCatalog({ ...scope, userId: "other" })).toBeNull();
  expect(await readScanCatalog({ ...scope, companyId: "other" })).toBeNull();
});

it("validates a registered item's type through RLS and caches it for offline use", async () => {
  const { client, select, eq } = fake();
  const item = await lookupScannedItem(client, scope, CHILD_ID, expected, true, new Date("2026-11-01T10:00:00Z"));
  expect(item).toEqual({ id: CHILD_ID, typeId: CHILD_TYPE, typeName: "Bin", verified: true, scannedAt: "2026-11-01T10:00:00.000Z" });
  expect(select).toHaveBeenCalledWith("id, item_type_id");
  expect(eq).toHaveBeenCalledWith("id", CHILD_ID);
  expect(await lookupScannedItem(client, scope, CHILD_ID, expected, false)).toMatchObject({ id: CHILD_ID, verified: true });
  await expect(lookupScannedItem(client, scope, CHILD_ID, { id: "truck", name: "Truck" }, false)).rejects.toThrow("Expected a Truck");
});

it("captures unknown offline codes as unverified without borrowing another account's cache", async () => {
  const { client } = fake();
  await lookupScannedItem(client, scope, CHILD_ID, expected, true);
  expect(await lookupScannedItem(client, { ...scope, userId: "other" }, CHILD_ID, expected, false))
    .toMatchObject({ id: CHILD_ID, typeId: null, verified: false });
});

it("recovers a dropped connection using explicitly unverified local capture", async () => {
  const { client, result } = fake();
  result.error = { message: "Failed to fetch" };
  expect(await lookupScannedItem(client, scope, CHILD_ID, expected, true)).toMatchObject({ verified: false, typeId: null });
});

it("rejects wrong types, unavailable items and explicit server errors", async () => {
  const { client, result } = fake();
  result.data.item_type_id = "truck";
  await expect(lookupScannedItem(client, scope, CHILD_ID, expected, true)).rejects.toThrow("Expected a Bin");
  result.data = null as never;
  await expect(lookupScannedItem(client, scope, CHILD_ID, expected, true)).rejects.toThrow("not registered");
  result.error = { code: "42501", message: "Access denied" };
  await expect(lookupScannedItem(client, scope, CHILD_ID, expected, true)).rejects.toThrow("Access denied");
});
