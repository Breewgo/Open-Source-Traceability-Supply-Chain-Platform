"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import AuthCard, { authInput } from "@/components/AuthCard";
import Button from "@/components/ButtonMobile";
import { authLink as pageLink, cameFromEmailLink, clearAuthLink, linkVerified, type AuthLink } from "@/lib/authLink";
import { homePathFor, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

export const MIN_PASSWORD = 8;

export function passwordProblem(password: string, confirm: string) {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return "Use at least one letter and one number.";
  if (password !== confirm) return "The two passwords don't match.";
  return "";
}

// Where invite emails (#33) and password reset emails (#6) land. Supabase signs the
// person in from the link, then they choose a password here.
export default function SetPasswordScreen({
  client = supabase,
  link = pageLink,
}: {
  client?: SupabaseClient | null;
  link?: AuthLink; // what this page was opened with (see src/lib/authLink.ts)
}) {
  const router = useRouter();
  const { loading, session, profile } = useSession(client);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(false); // show both passwords as plain text

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = passwordProblem(password, confirm);
    if (problem) return setError(problem);
    if (!client) return setError("Supabase isn't configured.");
    setSaving(true);
    setError("");
    const { error: updateError } = await client.auth.updateUser({ password });
    setSaving(false);
    if (updateError) return setError(updateError.message);
    clearAuthLink();
    setDone(true);
  }

  // After saving, show "Password saved" briefly, then open the app.
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => router.replace(homePathFor(profile)), 1200);
    return () => clearTimeout(timer);
  }, [done, profile, router]);

  // While the server renders this page there's no Supabase connection (and no link
  // to read), so it shows "Checking" too; otherwise the browser's first render would
  // disagree with the server's and briefly flash "expired".
  const checking = loading || (!client && typeof window === "undefined");
  if (checking) {
    return (
      <AuthCard title="Set your password" subtitle="Checking your link…">
        <span />
      </AuthCard>
    );
  }

  // The form only appears when Supabase accepted this page's link (the session holds
  // the link's token). A failed or expired link, a typed-in "#type=recovery", or a
  // plain visit can't change the password of whoever is signed in on this device.
  if (done) {
    return (
      <AuthCard title="Password saved" subtitle="Taking you to the app…">
        <p role="status" className="text-sm font-medium text-green-800">
          You can sign in with this password from now on.
        </p>
      </AuthCard>
    );
  }

  if (link.error || !session || !linkVerified(link, session)) {
    const opened = cameFromEmailLink(link);
    return (
      <AuthCard
        title={opened || !session ? "This link has expired" : "Open the link from your email"}
        subtitle={
          opened || !session
            ? "Links work once and expire after a while."
            : "To set or change your password, use the link in your invite or reset email."
        }
      >
        <p className="text-sm font-normal text-gray-700">
          If you were invited, ask your manager to send a new invite. If you were resetting your password, request a new link.
        </p>
        <Link href="/forgot-password" className="text-sm font-medium text-primary underline">
          Send a new reset link
        </Link>
      </AuthCard>
    );
  }

  const name = profile?.full_name?.split(" ")[0];
  return (
    <AuthCard
      title="Set your password"
      subtitle={`${name ? `Hi ${name}! ` : ""}Choose a password for ${session.user.email ?? "your account"}.`}
    >
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-password" className="text-sm font-medium text-gray-700">
            New password
          </label>
          <input
            id="new-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInput}
          />
          <p className="text-xs font-normal text-gray-600">At least {MIN_PASSWORD} characters, with a letter and a number.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirm-password" className="text-sm font-medium text-gray-700">
            Confirm password
          </label>
          <input
            id="confirm-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={authInput}
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-normal text-gray-700">
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
            aria-controls="new-password confirm-password"
            className="size-4 accent-primary"
          />
          Show passwords
        </label>
        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save password"}
        </Button>
      </form>
    </AuthCard>
  );
}
