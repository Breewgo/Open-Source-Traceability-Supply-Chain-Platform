// Fake Supabase client for the admin scans list: a select chain that returns
// `rows` (or `error`), plus a Realtime channel the test can fire inserts on.
import type { SupabaseClient } from "@supabase/supabase-js";

type Query = { table: string; select: string | null; order: unknown; limit: number | null; eq?: [string, unknown] };
type Channel = {
  name: string;
  listeners: { type: string; filter: unknown; cb: (payload: unknown) => void }[];
  on: (type: string, filter: unknown, cb: (payload: unknown) => void) => Channel;
  subscribe: (statusCb?: (s: string) => void) => Channel;
};

export function fakeScansClient({ rows = [] as unknown[], error = null as null | { message: string } } = {}) {
  const fake = {
    rows,
    error,
    queries: [] as Query[],
    channels: [] as Channel[],
    removed: [] as Channel[],
    from(table: string) {
      const q: Query = { table, select: null, order: null, limit: null };
      fake.queries.push(q);
      const chain = {
        select: (cols: string) => ((q.select = cols), chain),
        eq: (col: string, value: unknown) => ((q.eq = [col, value]), chain),
        order: (col: string, opts: unknown) => ((q.order = [col, opts]), chain),
        limit: (n: number) => {
          q.limit = n;
          return Promise.resolve({ data: fake.error ? null : fake.rows, error: fake.error });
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
        for (const l of ch.listeners) if (!fake.removed.includes(ch)) l.cb({ eventType: "INSERT", new: record });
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
