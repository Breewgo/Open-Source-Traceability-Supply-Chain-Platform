"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isConfigured } from "@/lib/supabase";
import { homePathFor, useSession } from "@/lib/session";

// Entry point: send the user to login or to their role's home page.
// TODO: We should redirect to login page, for now I will asume this is okay.
export default function Home() {
  const router = useRouter();
  const { loading, session, profile } = useSession();

  useEffect(() => {
    if (!isConfigured || loading) return;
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
