import type { SupabaseClient } from "@supabase/supabase-js";

export type ObjectRecord = { id: string; created_at: string };
export type ObjectRecordDetails = ObjectRecord & { data: Record<string, unknown> };
type RecordRow = ObjectRecord & { data?: unknown };
type RecordsClient = Pick<SupabaseClient, "from">;

// Keyset pagination also works when the project's API row limit is below 500.
// RLS applies to every request.
async function fetchRecords<T>(
  client: RecordsClient, typeId: string, signal: AbortSignal | undefined,
  includeFields: boolean, readRecord: (row: RecordRow) => T,
): Promise<T[]> {
  if (!typeId) throw new Error("Choose an object before loading its records.");
  const records: T[] = [];
  let cursor = "";
  for (;;) {
    signal?.throwIfAborted();
    const items = client.from("items");
    const selection = includeFields ? items.select("id, created_at, data") : items.select("id, created_at");
    let query = selection.eq("item_type_id", typeId)
      .order("id", { ascending: true }).limit(500);
    if (cursor) query = query.gt("id", cursor);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("The server returned invalid object records.");
    if (data.length === 0) return records;
    for (const row of data) {
      if (typeof row?.id !== "string" || row.id <= cursor) {
        throw new Error("The server returned object identifiers out of order.");
      }
      records.push(readRecord(row));
      cursor = row.id;
    }
  }
}

export function fetchObjectRecords(client: RecordsClient, typeId: string, signal?: AbortSignal): Promise<ObjectRecord[]> {
  return fetchRecords(client, typeId, signal, false, ({ id, created_at }) => ({ id, created_at }));
}

export function fetchObjectRecordDetails(
  client: RecordsClient, typeId: string, signal?: AbortSignal,
): Promise<ObjectRecordDetails[]> {
  return fetchRecords(client, typeId, signal, true, ({ id, created_at, data }) => {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("The server returned invalid object fields.");
    }
    return { id, created_at, data: data as Record<string, unknown> };
  });
}

export async function updateObjectRecord(
  client: RecordsClient, typeId: string, record: ObjectRecordDetails, data: ObjectRecordDetails["data"],
) {
  const result = await client.from("items").update({ data }).eq("id", record.id)
    .eq("item_type_id", typeId).eq("data", JSON.stringify(record.data)).select("id");
  if (result.error) throw new Error(result.error.message);
  if (!result.data?.length) {
    throw new Error("This record changed or is no longer available. Close the editor and refresh records before trying again.");
  }
}

export async function deleteObjectRecord(client: RecordsClient, typeId: string, id: string) {
  const { data, error } = await client.from("items").delete().eq("id", id).eq("item_type_id", typeId).select("id");
  if (error?.code === "23001" || error?.code === "23503") {
    throw new Error("This instance is used by a trace or shipment record and cannot be deleted.");
  }
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("No instance was deleted. Refresh records to check whether it is still available.");
}

// A short display label, not a new business ID. The full UUID remains visible.
export const shortObjectId = (record: Pick<ObjectRecord, "id">) => record.id.slice(-8);

export function objectRecordsCsv(name: string, records: Pick<ObjectRecord, "id">[]): string {
  const cell = (value: string) => {
    // Quoting alone does not stop spreadsheets from evaluating a formula.
    const text = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return "\uFEFF" + [[`${name} ID`, "UUID"], ...records.map((record) => [shortObjectId(record), record.id])]
    .map((row) => row.map(cell).join(",")).join("\r\n");
}
