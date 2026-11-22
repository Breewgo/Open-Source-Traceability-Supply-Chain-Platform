import type { ItemTypeSummary } from "@/lib/itemTypes";
import type { TraceEvent, TraceType } from "@/lib/traceData";

export const TRACE_ID = "aaaaaaaa-0000-4000-8000-000000000010";
export const PARENT_ID = "ffffffff-0000-4000-8000-000000000001";
export const CHILD_ID = "bbbbbbbb-0000-4000-8000-000000000001";
export const PARENT_TYPE = "aaaaaaaa-0000-4000-8000-000000000020";
export const CHILD_TYPE = "aaaaaaaa-0000-4000-8000-000000000030";
export const harvest: TraceType = { id: TRACE_ID, name: "Harvest", parent_type_id: PARENT_TYPE,
  parent_name: "Field", child_type_id: CHILD_TYPE, child_name: "Bin", instance_count: 0 };
export const parentType: ItemTypeSummary = { id: PARENT_TYPE, name: "Field", childTypeId: CHILD_TYPE,
  fields: [], itemCount: 1 };
export const childType: ItemTypeSummary = { id: CHILD_TYPE, name: "Bin", childTypeId: null,
  fields: [], itemCount: 2 };
export const traceEvent = (over: Partial<TraceEvent> = {}): TraceEvent => ({
  link_id: "aaaaaaaa-0000-4000-8000-000000000100", trace_type_id: TRACE_ID,
  parent_item_id: PARENT_ID, child_item_ids: [CHILD_ID], location_id: null,
  details: { note: "Morning harvest" }, linked_at: "2026-11-01T18:15:00Z",
  linked_by: "aaaaaaaa-0000-4000-8000-000000000200", child_count: 1, synced_at: "2026-11-01T18:15:02Z",
  parent: { id: PARENT_ID, type_name: "Field" }, children: [{ id: CHILD_ID, type_name: "Bin" }],
  actor_name: "Ana", location_name: null, ...over,
});
