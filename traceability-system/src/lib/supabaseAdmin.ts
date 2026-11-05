import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client with the service role ("secret") key. It bypasses RLS,
// so it's only used in API routes after checking who's calling. The key has no
// NEXT_PUBLIC_ prefix, so Next never sends it to the browser, and this file is only
// imported by route handlers.
export function createAdminClient(
  url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
): SupabaseClient | null {
  if (typeof window !== "undefined") throw new Error("createAdminClient is server-only.");
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const bearerToken = (request: Request) => {
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
};

export const notConfigured = () =>
  Response.json(
    { message: "Invites aren't set up on this server yet: add SUPABASE_SERVICE_ROLE_KEY (see the README)." },
    { status: 503 }
  );
