import type { SupabaseClient } from "@supabase/supabase-js";
import type { ItemLink, LinkDraft } from "./links";
import { newId } from "./uuid";

type DbClient = Pick<SupabaseClient, "rpc">;
export type TraceTypeDraft = { id: string; name: string; parent_type_id: string };
export type TraceType = TraceTypeDraft & {
  parent_name: string;
  child_type_id: string | null;
  child_name: string | null;
  instance_count: number;
};
export type TraceInstanceType = Omit<TraceType, "instance_count">;
type TraceInstanceValues = Pick<LinkDraft, "parent_item_id" | "child_item_ids" | "location_id" | "details">;
export type TraceItem = { id: string; type_name: string };
export type TraceEvent = ItemLink & {
  trace_type_id: string | null;
  parent: TraceItem;
  children: TraceItem[];
  actor_name: string;
  location_name: string | null;
};

export const newTraceTypeDraft = (): TraceTypeDraft => ({ id: newId(), name: "", parent_type_id: "" });

export async function saveTraceType(client: DbClient, draft: TraceTypeDraft): Promise<TraceTypeDraft> {
  const { data, error } = await client.rpc("create_trace_type", {
    p_id: draft.id, p_name: draft.name.trim(), p_parent_type_id: draft.parent_type_id,
  });
  if (error) {
    if (error.code === "23505" && error.message.includes("trace_types_company_name")) {
      throw new Error("A trace with this name already exists.");
    }
    throw new Error(error.message);
  }
  return data as TraceTypeDraft;
}

export async function removeTraceType(client: DbClient, id: string): Promise<void> {
  const { error } = await client.rpc("remove_trace_type", { p_id: id });
  if (error) throw new Error(error.message);
}

export async function deleteTraceInstance(client: DbClient, linkId: string): Promise<void> {
  const { error } = await client.rpc("delete_trace_instance", { p_link_id: linkId });
  if (error) throw new Error(error.message);
}

export async function updateTraceInstance(
  client: DbClient, original: TraceInstanceValues & { link_id: string }, changes: TraceInstanceValues,
): Promise<void> {
  const { link_id, parent_item_id, child_item_ids, location_id, details } = original;
  const { error } = await client.rpc("update_trace_instance", {
    p_link_id: link_id,
    p_expected: { parent_item_id, child_item_ids: [...child_item_ids].sort(), location_id, details },
    p_parent_item_id: changes.parent_item_id,
    p_child_item_ids: changes.child_item_ids,
    p_location_id: changes.location_id,
    p_details: changes.details,
  });
  if (error) throw new Error(error.message);
}

export async function fetchTraceTypes(client: DbClient): Promise<TraceType[]> {
  const { data, error } = await client.rpc("list_trace_types");
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error("The server returned invalid trace types.");
  return data as TraceType[];
}

export async function fetchTraceEvents(client: DbClient): Promise<TraceEvent[]> {
  const records: TraceEvent[] = [];
  let after: string | null = null;
  for (;;) {
    const response: { data: unknown; error: { message: string } | null } =
      await client.rpc("list_trace_data", { p_after: after, p_limit: 200 });
    const { data, error } = response;
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("The server returned invalid trace records.");
    if (!data.length) return records.sort((a, b) =>
      Date.parse(b.linked_at) - Date.parse(a.linked_at) || a.link_id.localeCompare(b.link_id));
    for (const row of data as TraceEvent[]) {
      if (typeof row.link_id !== "string" || (after !== null && row.link_id <= after)) {
        throw new Error("The server returned trace identifiers out of order.");
      }
      records.push(row);
      after = row.link_id;
    }
  }
}

export function subscribeToTraceData(client: SupabaseClient, onChange: () => void, onStatus: (status: string) => void) {
  const channel = client.channel(`admin-traces-${newId()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "links" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "trace_types" }, onChange)
    .subscribe(onStatus);
  return () => { void client.removeChannel(channel); };
}

export const traceItemLabel = (item: TraceItem) => `${item.type_name} ${item.id.slice(-8)}`;

export function traceEventsCsv(records: TraceEvent[], types: TraceType[]): string {
  const names = new Map(types.map((type) => [type.id, type.name]));
  const cell = (value: string) => `"${(/^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
  const rows = [["Trace ID", "Trace type", "Parent type", "Parent ID", "Child type", "Child ID",
    "User", "User ID", "Location", "Location ID", "Linked at", "Synced at", "Details"],
    ...records.flatMap((record) => record.children.map((child) => [record.link_id,
      names.get(record.trace_type_id ?? "") ?? "Uncategorized", record.parent.type_name,
      record.parent_item_id, child.type_name, child.id, record.actor_name, record.linked_by,
      record.location_name ?? "", record.location_id ?? "", record.linked_at, record.synced_at,
      JSON.stringify(record.details)]))];
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
