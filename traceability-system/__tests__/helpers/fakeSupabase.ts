// Stands in for the Supabase client in sync tests. Upserts with ignoreDuplicates
// behave like INSERT ... ON CONFLICT (id) DO NOTHING; other upserts replace rows.
// respond(row, callNumber) can return an error or throw to simulate failures.
import type { ScansClient } from "@/lib/syncScans";

type Err = { code?: string; message: string };
type Outcome = null | Err | { storeThenError: Err };
type FakeRow = { id: string };

function isFakeRow(row: object): row is FakeRow {
  return "id" in row && typeof row.id === "string";
}

export function fakeSupabase({
  respond = () => null,
}: {
  respond?: (row: FakeRow, call: number) => Outcome | Promise<Outcome>;
} = {}) {
  const rows = new Map<string, FakeRow>();
  const calls: {
    table: string;
    operation: "upsert" | "update";
    row: FakeRow;
    options?: { onConflict: string; ignoreDuplicates: boolean };
  }[] = [];
  const client: ScansClient = {
    from(table) {
      return {
        async upsert(row, options) {
          if (!isFakeRow(row)) throw new Error("Expected an upsert row with an id.");
          calls.push({ table, operation: "upsert", row, options });
          const outcome = await respond(row, calls.length);
          if (outcome && "storeThenError" in outcome) {
            // The server saved it but the reply never arrived.
            if (!rows.has(row.id)) rows.set(row.id, row);
            return { error: outcome.storeThenError };
          }
          if (outcome) return { error: outcome };
          if (!(options.ignoreDuplicates && rows.has(row.id))) {
            rows.set(row.id, row);
          }
          return { error: null };
        },
        update(row) {
          return {
            async eq(_column, id) {
              const update = { ...row, id };
              calls.push({ table, operation: "update", row: update });
              const outcome = await respond(update, calls.length);
              if (outcome && "storeThenError" in outcome) {
                const existing = rows.get(id);
                if (existing) rows.set(id, { ...existing, ...row, id });
                return { error: outcome.storeThenError };
              }
              if (outcome) return { error: outcome };
              const existing = rows.get(id);
              if (existing) rows.set(id, { ...existing, ...row, id });
              return { error: null };
            },
          };
        },
      };
    },
  };
  return Object.assign(client, { rows, calls });
}
