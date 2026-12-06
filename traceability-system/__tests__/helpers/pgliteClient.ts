import type { PGlite } from "@electric-sql/pglite";
import type { ScanRow } from "@/lib/syncScans";
import { as } from "./pgdb";

type DbError = { code?: string; message: string };
const toError = (e: unknown): DbError => ({ code: (e as { code?: string }).code, message: (e as Error).message });

// The few supabase-js calls the app makes, executed against PGlite as a given
// user (or anonymously), with RLS applied like PostgREST would.
export function pgliteClient(db: PGlite, userId: string | null = null) {
  const run = async (sql: string, params: unknown[]) => {
    try {
      await as(db, userId, (tx) => tx.query(sql, params));
      return { error: null };
    } catch (e) {
      return { error: toError(e) };
    }
  };
  return {
    from(table: string) {
      return {
        // syncScans: upsert(row, { onConflict: "id", ignoreDuplicates: true })
        async upsert(row: ScanRow, { onConflict, ignoreDuplicates }: { onConflict: string; ignoreDuplicates: boolean }) {
          if (table !== "scans" || onConflict !== "id" || !ignoreDuplicates) throw new Error("unsupported upsert");
          return run(
            `insert into scans (id, company_id, item_id, scanned_by, scanned_at)
             values ($1, $2, $3, $4, $5) on conflict (id) do nothing`,
            [row.id, row.company_id, row.item_id, row.scanned_by, row.scanned_at]
          );
        },
        update(row: { finalized_at?: string | null }) {
          return {
            eq: async (column: string, value: string) => {
              if (table !== "route_sessions" || column !== "id") throw new Error("unsupported update");
              return run("update route_sessions set finalized_at = $1 where id = $2", [row.finalized_at, value]);
            },
          };
        },
        // registerItem: insert({ id, company_id, item_type_id, data, created_by })
        async insert(row: { id: string; company_id: string; item_type_id: string; data: unknown; created_by: string }) {
          if (table !== "items") throw new Error("unsupported insert");
          return run(
            `insert into items (id, company_id, item_type_id, data, created_by) values ($1, $2, $3, $4, $5)`,
            [row.id, row.company_id, row.item_type_id, JSON.stringify(row.data), row.created_by]
          );
        },
      };
    },
    async rpc(fn: string, args: { p_item_id: string }) {
      if (fn !== "trace_item") throw new Error("unsupported rpc");
      try {
        const { rows } = await as(db, userId, (tx) =>
          tx.query<{ r: unknown }>("select public.trace_item($1) as r", [args.p_item_id])
        );
        return { data: rows[0].r, error: null };
      } catch (e) {
        return { data: null, error: toError(e) };
      }
    },
  };
}
