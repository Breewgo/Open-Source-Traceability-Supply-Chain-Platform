// Stands in for the Supabase client in sync tests. It keeps rows like the real
// scans table: upsert with ignoreDuplicates is INSERT ... ON CONFLICT (id) DO NOTHING.
// respond(row, callNumber) can return an error or throw to simulate failures.
import type { ScanRow, ScansClient } from "@/lib/syncScans";

type Err = { code?: string; message: string };
type Outcome = null | Err | { storeThenError: Err };

export function fakeSupabase({ respond = (() => null) as (row: ScanRow, call: number) => Outcome | Promise<Outcome> } = {}) {
  const rows = new Map<string, ScanRow>();
  const calls: { table: string; row: ScanRow; options: { onConflict: string; ignoreDuplicates: boolean } }[] = [];
  const client: ScansClient = {
    from(table) {
      return {
        async upsert(row, options) {
          calls.push({ table, row, options });
          const outcome = await respond(row, calls.length);
          if (outcome && "storeThenError" in outcome) {
            // The server saved it but the reply never arrived.
            if (!rows.has(row.id)) rows.set(row.id, row);
            return { error: outcome.storeThenError };
          }
          if (outcome) return { error: outcome };
          if (!(options.ignoreDuplicates && rows.has(row.id))) {
            if (rows.has(row.id)) return { error: { code: "23505", message: "duplicate key" } };
            rows.set(row.id, row);
          }
          return { error: null };
        },
      };
    },
  };
  return Object.assign(client, { rows, calls });
}
