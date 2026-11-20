import type { SupabaseClient } from "@supabase/supabase-js";
import { CHILD_ID, CHILD_TYPE, PARENT_ID, PARENT_TYPE, harvest } from "./traceFixtures";

export const SECOND_BIN = "bbbbbbbb-0000-4000-8000-000000000002";
export const SCAN_TRUCK = "cccccccc-0000-4000-8000-000000000001";
export const truckTrace = { ...harvest, id: "truck-trace", name: "Truck loading", parent_name: "Truck", parent_type_id: "truck-type" };

export function fakeLinkScannerClient() {
  const types = [harvest, truckTrace];
  const items = new Map([[PARENT_ID, PARENT_TYPE], [CHILD_ID, CHILD_TYPE], [SECOND_BIN, CHILD_TYPE], [SCAN_TRUCK, "truck-type"]]);
  const locations = [{ location_id: "location-1", name: "Orchard", location_type: "farm", address: "Farm Rd" }];
  const lookup = jest.fn(async (id: string) => ({ data: items.has(id) ? { id, item_type_id: items.get(id) } : null, error: null }));
  const rpc = jest.fn(async (name: string) => ({ data: name === "list_trace_types" ? types : {}, error: null }));
  const from = jest.fn((table: string) => ({ select: () => ({
    order: async () => ({ data: table === "locations" ? locations : [], error: null }),
    eq: (_column: string, id: string) => ({ maybeSingle: () => lookup(id) }),
  }) }));
  return Object.assign({ rpc, from } as unknown as SupabaseClient, { fake: { types, items, locations, lookup, rpc, from } });
}
