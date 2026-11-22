import type { SupabaseClient } from "@supabase/supabase-js";
import { newId } from "./uuid";

export type RecentRoute = {
  id: string;
  finalizedAt: string;
  createdBy: string;
  createdByName: string;
};

type RouteRow = {
  id: string;
  finalized_at: string;
  created_by: string;
  creator: { full_name: string | null } | null;
};

export async function fetchRecentFinalizedRoutes(
  client: SupabaseClient,
  limit = 200
): Promise<RecentRoute[]> {
  const { data, error } = await client
    .from("route_sessions")
    .select("id, finalized_at, created_by, creator:profiles(full_name)")
    .not("finalized_at", "is", null)
    .order("finalized_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as RouteRow[]).map((route) => {
    if (!route.finalized_at) throw new Error("A finalized route is missing its completion time.");
    return {
      id: route.id,
      finalizedAt: route.finalized_at,
      createdBy: route.created_by,
      createdByName: route.creator?.full_name ?? "Unknown",
    };
  });
}

export function subscribeToRoutes(
  client: SupabaseClient,
  onChange: () => void,
  onStatus: (status: string) => void = () => {}
): () => void {
  const channel = client
    .channel(`admin-recent-routes-${newId()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "route_sessions" }, onChange)
    .subscribe(onStatus);
  return () => {
    void client.removeChannel(channel);
  };
}
