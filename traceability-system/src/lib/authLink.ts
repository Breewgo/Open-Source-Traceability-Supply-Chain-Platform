// What the page was opened with: an invite or password-reset link from an email puts
// "#...&type=invite" (or recovery, or an error) in the URL. supabase-js reads that and
// then clears it, so it's captured here first; src/lib/supabase.ts imports this module
// before creating the client.

// accessToken is the token Supabase put in the link. The type alone is just text
// anyone can type into the address bar; only a session holding this exact token
// proves Supabase accepted the link (see linkVerified below).
export type AuthLink = { type: "invite" | "recovery" | null; error: string | null; accessToken: string | null };

export function readAuthLink(hash: string, search = ""): AuthLink {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const type = h.get("type");
  const accessToken = h.get("access_token");
  const error = h.get("error_description") || h.get("error") || q.get("error_description") || q.get("error");
  return {
    type: accessToken && (type === "invite" || type === "recovery") ? type : null,
    error: error ? error.replace(/\+/g, " ") : null,
    accessToken: accessToken || null,
  };
}

// The link this page load came from. Cleared once the password is set, so later
// visits don't treat the old link as new.
export const authLink: AuthLink =
  typeof window !== "undefined" && window.location
    ? readAuthLink(window.location.hash, window.location.search)
    : { type: null, error: null, accessToken: null };

export function clearAuthLink() {
  authLink.type = null;
  authLink.error = null;
  authLink.accessToken = null;
}

export const cameFromEmailLink = (link: AuthLink) => link.type !== null || link.error !== null;

// True only when Supabase accepted this page's invite/reset link: the signed-in
// session is the one the link created. A typed-in "#type=recovery", a made-up token,
// or a link that failed while someone else is signed in all leave a different session.
export const linkVerified = (link: AuthLink, session: { access_token?: string } | null | undefined) =>
  link.type !== null && link.accessToken !== null && session?.access_token === link.accessToken;
