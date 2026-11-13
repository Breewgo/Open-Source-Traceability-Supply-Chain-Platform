import type { SupabaseClient } from "@supabase/supabase-js";
import { newId } from "./uuid";

// Admin Dashboard data: the newest scans with who scanned what.
// scanner and item are PostgREST embeds through the scans → profiles and
// scans → items → item_types foreign keys. RLS limits rows to the admin's company.
export const RECENT_SCANS_SELECT =
  "id, item_id, scanned_at, received_at, scanner:profiles(full_name), item:items(item_type:item_types(name))";

export type RecentScan = {
  id: string;
  itemId: string;
  itemType: string;
  scannedBy: string;
  scannedAt: string;
  receivedAt: string;
};

type Row = {
  id: string;
  item_id: string;
  scanned_at: string;
  received_at: string;
  scanner: { full_name: string | null } | null;
  item: { item_type: { name: string } | null } | null;
};

// scannedBy narrows it to one person's scans (the field app's help form uses it).
export async function fetchRecentScans(client: SupabaseClient, limit = 50, scannedBy?: string): Promise<RecentScan[]> {
  let query = client.from("scans").select(RECENT_SCANS_SELECT);
  if (scannedBy) query = query.eq("scanned_by", scannedBy);
  const { data, error } = await query.order("received_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data as unknown as Row[]).map((s) => ({
    id: s.id,
    itemId: s.item_id,
    itemType: s.item?.item_type?.name ?? "Item",
    scannedBy: s.scanner?.full_name ?? "Unknown",
    scannedAt: s.scanned_at,
    receivedAt: s.received_at,
  }));
}

// Calls onChange whenever a scan is inserted (Supabase Realtime) and
// onStatus with the channel status ("SUBSCRIBED", "CHANNEL_ERROR", ...).
// Returns an unsubscribe function.
export function subscribeToScans(
  client: SupabaseClient,
  onChange: () => void,
  onStatus: (status: string) => void = () => {}
): () => void {
  const channel = client
    // A fresh topic each time: supabase-js hands back an existing channel with the same
    // name, and one that's still leaving would never resubscribe.
    .channel(`admin-recent-scans-${newId()}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "scans" }, onChange)
    .subscribe(onStatus);
  return () => {
    void client.removeChannel(channel);
  };
}
