"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, ErrorText, Input, Label, Muted, Screen } from "@/components/ui";
import { homePathFor, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

// One login for employees and managers; the role decides where they land.
// client defaults to the app's browser client; tests pass a fake one.
export default function LoginScreen({ client = supabase }: { client?: SupabaseClient | null }) {
  const router = useRouter();
  const { loading, session, profile } = useSession(client);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Already signed in (including offline with a saved session): skip the form.
  useEffect(() => {
    if (!loading && session && profile) router.replace(homePathFor(profile));
  }, [loading, session, profile, router]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!client) return setError("Supabase isn't configured. Copy .env.example to .env.local.");
    if (!email || !password) return setError("Enter your email and password.");
    if (typeof navigator !== "undefined" && navigator.onLine === false)
      return setError("You're offline. Connect once to log in; after that you'll stay signed in offline.");
    setSubmitting(true);
    const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setSubmitting(false);
    if (authError) setError(authError.message);
    // On success useSession picks up the new session and the effect above redirects.
  }

  const noProfile = !loading && session && !profile;

  return (
    <Screen title="Traceability Login">
      <Card>
        <form onSubmit={handleLogin} noValidate>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@farm.com" />
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <ErrorText>
            {error || (noProfile ? "Signed in, but this account has no profile yet. Ask an admin (see supabase/seed.sql)." : "")}
          </ErrorText>
          <Button type="submit" disabled={submitting} className="mt-4 w-full">
            {submitting ? "Logging in…" : "Login"}
          </Button>
        </form>
      </Card>
      <Muted>Accounts are created by your manager.</Muted>
    </Screen>
  );
}
