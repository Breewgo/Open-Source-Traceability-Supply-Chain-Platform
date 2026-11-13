"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { authLink, cameFromEmailLink } from "@/lib/authLink";
import { isConfigured } from "@/lib/supabase";
import { homePathFor, useSession } from "@/lib/session";

// Entry point: send the user to login or to their role's home page.
export default function Home() {
  const router = useRouter();
  const { loading, session, profile } = useSession();

  useEffect(() => {
    if (!isConfigured) return;
    // An invite or reset link that Supabase sent to the home page instead of
    // /set-password (its address wasn't on the redirect list): finish it there.
    if (cameFromEmailLink(authLink)) return router.replace("/set-password");
    if (loading) return;
    router.replace(session && profile ? homePathFor(profile) : "/login");
  }, [loading, session, profile, router]);

  return (
    <main className="flex flex-1 items-center justify-center p-6 text-center">
      {isConfigured ? (
        <p className="text-zinc-500">Loading…</p>
      ) : (
        <p>
          Supabase isn&apos;t configured. Copy <code>.env.example</code> to <code>.env.local</code>, fill in your project
          URL and anon key, then restart the dev server.
        </p>
      )}
    </main>
  );
}
