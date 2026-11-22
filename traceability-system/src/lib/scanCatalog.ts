import type { SupabaseClient } from "@supabase/supabase-js";
import { getTrace, updateTrace } from "../../lib/database.js";
import { listLocations, type Location } from "./links";
import { fetchTraceTypes, type TraceType } from "./traceData";
import { scanStorageKey, type ScannedItem, type ScanScope } from "./traceScanDrafts";

export type ScanCatalog = { types: TraceType[]; locations: Location[] };

export async function readScanCatalog(scope: ScanScope): Promise<ScanCatalog | null> {
  const saved = await getTrace(scanStorageKey(scope, "catalog")) as { catalog: ScanCatalog } | undefined;
  return saved?.catalog ?? null;
}

export async function refreshScanCatalog(client: SupabaseClient, scope: ScanScope): Promise<ScanCatalog> {
  const [types, locations] = await Promise.all([fetchTraceTypes(client), listLocations(client)]);
  const catalog = { types, locations };
  await updateTrace({ id: scanStorageKey(scope, "catalog"), kind: "scan-catalog", catalog });
  return catalog;
}

export async function lookupScannedItem(client: SupabaseClient, scope: ScanScope, id: string,
  expected: { id: string; name: string }, online: boolean, now = new Date()): Promise<ScannedItem> {
  const key = scanStorageKey(scope, "item", id);
  async function offlineItem() {
    const cached = await getTrace(key) as ScannedItem | undefined;
    if (cached && cached.typeId !== expected.id) throw new Error(`Expected a ${expected.name} QR code.`);
    return { id, typeId: cached?.typeId ?? null, typeName: expected.name, verified: Boolean(cached), scannedAt: now.toISOString() };
  }
  if (!online) return offlineItem();
  const { data, error } = await client.from("items").select("id, item_type_id").eq("id", id).maybeSingle();
  if (error) {
    // A dropped connection can still capture the code locally, explicitly marked
    // unverified. Database rejections never fall back to cached authorization.
    if (!error.code) return offlineItem();
    throw new Error(error.message);
  }
  const row = data as { id: string; item_type_id: string } | null;
  if (!row) throw new Error("This item is not registered or is unavailable to your company.");
  if (row.item_type_id !== expected.id) throw new Error(`Expected a ${expected.name} QR code.`);
  const item: ScannedItem = { id, typeId: row.item_type_id, typeName: expected.name, verified: true, scannedAt: now.toISOString() };
  await updateTrace({ ...item, id: key, itemId: id, kind: "scan-item" });
  return item;
}
