// Fake Supabase client for the admin scans list: a select chain that returns
// `rows` (or `error`), plus a Realtime channel the test can fire inserts on.
import type { SupabaseClient } from "@supabase/supabase-js";

type Query = { table: string; select: string | null; order: unknown; not: unknown; limit: number | null };
type Channel = {
  name: string;
  listeners: { type: string; filter: unknown; cb: (payload: unknown) => void }[];
  on: (type: string, filter: unknown, cb: (payload: unknown) => void) => Channel;
  subscribe: (statusCb?: (s: string) => void) => Channel;
};

export function fakeScansClient({
  rows = [] as unknown[],
  routes = [] as unknown[],
  error = null as null | { message: string },
} = {}) {
  const fake = {
    rows,
    routes,
    error,
    queries: [] as Query[],
    channels: [] as Channel[],
    removed: [] as Channel[],
    from(table: string) {
      const q: Query = { table, select: null, order: null, not: null, limit: null };
      fake.queries.push(q);
      const chain = {
        select: (cols: string) => ((q.select = cols), chain),
        order: (col: string, opts: unknown) => ((q.order = [col, opts]), chain),
        not: (col: string, operator: string, value: unknown) => ((q.not = [col, operator, value]), chain),
        limit: (n: number) => {
          q.limit = n;
          const data = table === "route_sessions"
            ? fake.routes.filter((row) =>
                typeof row === "object" && row !== null && "finalized_at" in row && row.finalized_at != null
              )
            : fake.rows;
          return Promise.resolve({ data: fake.error ? null : data, error: fake.error });
        },
      };
      return chain;
    },
    channel(name: string) {
      const ch: Channel = {
        name,
        listeners: [],
        on: (type, filter, cb) => (ch.listeners.push({ type, filter, cb }), ch),
        subscribe: (statusCb) => {
          statusCb?.("SUBSCRIBED");
          return ch;
        },
      };
      fake.channels.push(ch);
      return ch;
    },
    removeChannel(ch: Channel) {
      fake.removed.push(ch);
      return Promise.resolve("ok");
    },
    // Simulate Postgres telling Realtime about a new scan row.
    emitInsert(record: unknown) {
      for (const ch of fake.channels)
        for (const l of ch.listeners) {
          if (
            !fake.removed.includes(ch) &&
            typeof l.filter === "object" &&
            l.filter !== null &&
            "table" in l.filter &&
            l.filter.table === "scans"
          ) {
            l.cb({ eventType: "INSERT", new: record });
          }
        }
    },
  };
  return Object.assign(fake as unknown as SupabaseClient, { fake });
}

export const scanRow = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  item_id: "00000000-0000-0000-0000-0000000b1001",
  scanned_at: "2026-10-22T20:00:00Z",
  received_at: "2026-10-22T20:00:05Z",
  scanner: { full_name: "Demo Employee" },
  item: { item_type: { name: "Bin" } },
  ...overrides,
});
