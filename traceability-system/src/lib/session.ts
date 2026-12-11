"use client";

import { useEffect, useState } from "react";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type Role = "admin" | "employee";
export type Profile = { id: string; company_id: string; full_name: string | null; role: Role };
export type SessionState = { loading: boolean; session: Session | null; profile: Profile | null };

const PROFILE_CACHE_KEY = "traceability.profile";

export function readCachedProfile(userId: string): Profile | null {
  try {
    const cached = JSON.parse(localStorage.getItem(PROFILE_CACHE_KEY) ?? "null");
    return cached && cached.id === userId ? cached : null;
  } catch {
    return null;
  }
}

export function writeCachedProfile(profile: Profile | null) {
  try {
    if (profile) localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(PROFILE_CACHE_KEY);
  } catch {
    // Private mode or storage blocked: the app still works online.
  }
}

// The signed-in user's role and company. Falls back to the cached copy when
// offline, so field workers who logged in once aren't locked out. If the server
// answers that there's no profile (e.g. they were removed from the team), the
// cached copy is dropped too.
export async function loadProfile(client: SupabaseClient, user: User): Promise<Profile | null> {
  const { data, error } = await client
    .from("profiles")
    .select("id, company_id, full_name, role")
    .eq("id", user.id)
    .single();
  if (error?.code === "PGRST116") {
    writeCachedProfile(null);
    return null;
  }
  if (error || !data) return readCachedProfile(user.id);
  writeCachedProfile(data as Profile);
  return data as Profile;
}

export function useSession(client: SupabaseClient | null = supabase): SessionState {
  const [state, setState] = useState<SessionState>({ loading: Boolean(client), session: null, profile: null });

  useEffect(() => {
    if (!client) return;
    let active = true;

    async function apply(session: Session | null) {
      const profile = session ? await loadProfile(client!, session.user) : null;
      if (active) setState({ loading: false, session, profile });
    }

    // Fires INITIAL_SESSION right away, then on every login/logout/refresh.
    // Supabase calls must not run inside this callback (it can deadlock), so defer.
    const { data: sub } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") writeCachedProfile(null);
      setTimeout(() => apply(session), 0);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [client]);

  return state;
}

export function homePathFor(profile: Pick<Profile, "role"> | null) {
  return profile?.role === "admin" ? "/admin" : "/employee";
}

export async function signOut(client: SupabaseClient | null = supabase) {
  writeCachedProfile(null);
  // Only this browser. Supabase's default ("global") ends every session for the account,
  // so one person signing out of a shared login signed everyone else out too.
  await client?.auth.signOut({ scope: "local" });
}
