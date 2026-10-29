import type { SupabaseClient } from "@supabase/supabase-js";
import { parseItemId } from "./qr";
import { createPublicClient } from "./supabase";

// Consumer Web Application data. Calls the trace_item() database function, which
// is open to anonymous visitors and returns only public fields and scan times.

export type Trace = {
  id: string;
  item_type: string;
  company: string;
  created_at: string;
  details: { label: string; value: unknown }[];
  scans: { id: string; scanned_at: string }[];
};

type RpcClient = Pick<SupabaseClient, "rpc">;

// Returns the trace, or null when the id is malformed or no such item exists.
export async function fetchTrace(client: RpcClient, rawItemId: string): Promise<Trace | null> {
  const itemId = parseItemId(rawItemId);
  if (!itemId || itemId !== String(rawItemId).toLowerCase()) return null; // a bare id only, not a URL
  const { data, error } = await client.rpc("trace_item", { p_item_id: itemId });
  if (error) throw new Error(error.message);
  return (data as Trace | null) ?? null;
}

export type TraceResult = { trace: Trace } | { notFound: true } | { error: string };

// What the page shows, with friendly messages instead of raw errors.
export async function loadTrace(itemId: string, client: RpcClient | null = createPublicClient()): Promise<TraceResult> {
  if (!client) return { error: "This site isn't connected to its database yet." };
  try {
    const trace = await fetchTrace(client, itemId);
    return trace ? { trace } : { notFound: true };
  } catch {
    return { error: "We couldn't load this product's history. Please try again." };
  }
}

// Times are shown in the farm's time zone so server and browser render the same text.
const timeFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});
export const formatTraceTime = (iso: string) => `${timeFormat.format(new Date(iso))} PT`;
