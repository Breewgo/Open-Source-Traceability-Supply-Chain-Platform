import type { SupabaseClient } from "@supabase/supabase-js";

export type ObjectRecord = { id: string; created_at: string };
type RecordsClient = Pick<SupabaseClient, "from">;

// Keyset pagination also works when the project's API row limit is below 500.
// RLS applies to every request; this helper never writes to the database.
export async function fetchObjectRecords(
  client: RecordsClient,
  typeId: string,
  signal?: AbortSignal,
): Promise<ObjectRecord[]> {
  if (!typeId) throw new Error("Choose an object before loading its records.");
  const records: ObjectRecord[] = [];
  let cursor = "";
  for (;;) {
    signal?.throwIfAborted();
    let query = client.from("items").select("id, created_at").eq("item_type_id", typeId)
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
      records.push({ id: row.id, created_at: row.created_at });
      cursor = row.id;
    }
  }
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
