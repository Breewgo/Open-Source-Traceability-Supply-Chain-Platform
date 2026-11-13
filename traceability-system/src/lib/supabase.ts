import { createClient, type SupabaseClient } from "@supabase/supabase-js";
// Must load before the client is created: it reads the email link from the URL
// before supabase-js clears it.
import "./authLink";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && anonKey);

// Browser client. The session is saved in localStorage, so a user who logged in
// once stays logged in when they reopen the app without signal.
// Only created in the browser: during server prerendering its token-refresh timer
// would break the build (and there's no session on the server anyway).
export const supabase: SupabaseClient | null =
  isConfigured && typeof window !== "undefined"
    ? createClient(url!, anonKey!, { auth: { persistSession: true, autoRefreshToken: true } })
    : null;

// Server-side client with no session, for public pages (nobody logs in there).
export function createPublicClient(
  publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
  publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
): SupabaseClient | null {
  if (!publicUrl || !publicKey) return null;
  return createClient(publicUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
