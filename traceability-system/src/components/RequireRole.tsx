"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { homePathFor, useSession, type Profile, type Role } from "@/lib/session";

type Props = {
  role?: Role;
  client?: SupabaseClient | null;
  children: (ctx: { session: Session; profile: Profile }) => ReactNode;
};

// Sends signed-out users to /login and users with the wrong role to their own home page.
export default function RequireRole({ role, client = supabase, children }: Props) {
  const router = useRouter();
  const { loading, session, profile } = useSession(client);
  const allowed = Boolean(session && profile && (!role || profile.role === role));

  useEffect(() => {
    if (loading) return;
    if (session && !profile) router.replace("/login"); // signed in but no profile: login explains
    else if (session && profile && !allowed) router.replace(homePathFor(profile));
    else if (!session) {
      // Next keeps visited pages alive in the background, so this state can be from before
      // the user logged in. Check the saved session before sending them to /login.
      let cancelled = false;
      (client ? client.auth.getSession() : Promise.resolve({ data: { session: null } })).then(({ data }) => {
        if (!cancelled && !data.session) router.replace("/login");
      });
      return () => {
        cancelled = true;
      };
    }
  }, [loading, session, profile, allowed, router, client]);

  if (!allowed) return <p className="p-6 text-center text-zinc-500">Loading…</p>;
  return <>{children({ session: session!, profile: profile! })}</>;
}
