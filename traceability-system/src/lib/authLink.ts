// What the page was opened with: an invite or password-reset link from an email puts
// "#...&type=invite" (or recovery, or an error) in the URL. supabase-js reads that and
// then clears it, so it's captured here first; src/lib/supabase.ts imports this module
// before creating the client.

export type AuthLink = { type: "invite" | "recovery" | null; error: string | null };

export function readAuthLink(hash: string, search = ""): AuthLink {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const type = h.get("type");
  const error = h.get("error_description") || h.get("error") || q.get("error_description") || q.get("error");
  return {
    type: type === "invite" || type === "recovery" ? type : null,
    error: error ? error.replace(/\+/g, " ") : null,
  };
}

// The link this page load came from. Cleared once the password is set, so later
// visits don't treat the old link as new.
export const authLink: AuthLink =
  typeof window !== "undefined" && window.location
    ? readAuthLink(window.location.hash, window.location.search)
    : { type: null, error: null };

export function clearAuthLink() {
  authLink.type = null;
  authLink.error = null;
}

export const cameFromEmailLink = (link: AuthLink) => link.type !== null || link.error !== null;
