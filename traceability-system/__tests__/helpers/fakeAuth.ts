// Fake Supabase auth + profiles for session and login tests.
import type { SupabaseClient } from "@supabase/supabase-js";

type Listener = (event: string, session: unknown) => void;

type AuthErr = null | { message: string; status?: number; name?: string; code?: string };

export function fakeAuthClient({
  session = null as null | { user: { id: string; email?: string }; access_token?: string },
  profile = null as null | Record<string, unknown>,
  signInError = null as AuthErr,
  updateError = null as AuthErr,
  resetError = null as AuthErr,
} = {}) {
  const listeners: Listener[] = [];
  const state = {
    session,
    profile,
    signInCalls: [] as unknown[],
    signedOut: false,
    signOutScope: null as string | null,
    updateCalls: [] as unknown[],
    resetCalls: [] as unknown[],
  };
  const client = {
    auth: {
      async getSession() {
        return { data: { session: state.session }, error: null };
      },
      onAuthStateChange(cb: Listener) {
        listeners.push(cb);
        cb("INITIAL_SESSION", state.session);
        return { data: { subscription: { unsubscribe: () => listeners.splice(listeners.indexOf(cb), 1) } } };
      },
      async signInWithPassword(creds: unknown) {
        state.signInCalls.push(creds);
        if (signInError) return { data: null, error: signInError };
        state.session = { user: { id: "user-1" } };
        listeners.forEach((l) => l("SIGNED_IN", state.session));
        return { data: { session: state.session }, error: null };
      },
      async updateUser(attrs: unknown) {
        state.updateCalls.push(attrs);
        return updateError ? { data: null, error: updateError } : { data: { user: state.session?.user }, error: null };
      },
      async resetPasswordForEmail(email: string, options: unknown) {
        state.resetCalls.push({ email, options });
        return { data: {}, error: resetError };
      },
      async signOut(options?: { scope?: string }) {
        state.signedOut = true;
        state.signOutScope = options?.scope ?? "global";
        state.session = null;
        listeners.forEach((l) => l("SIGNED_OUT", null));
        return { error: null };
      },
    },
    from() {
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: async () =>
          state.profile ? { data: state.profile, error: null } : { data: null, error: { message: "offline" } },
      };
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, state };
}
