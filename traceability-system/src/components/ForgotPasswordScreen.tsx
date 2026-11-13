"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import AuthCard, { authInput } from "@/components/AuthCard";
import Button from "@/components/ButtonMobile";
import { siteUrl } from "@/lib/siteUrl";
import { supabase } from "@/lib/supabase";

// Forgot password (#6): Supabase emails a reset link that opens /set-password.
// The answer is the same whether or not the email has an account, so this page
// can't be used to find out who works here.
export default function ForgotPasswordScreen({
  client = supabase,
  origin,
}: {
  client?: SupabaseClient | null;
  origin?: string;
}) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setError("Enter the email you sign in with.");
    if (!client) return setError("Supabase isn't configured.");
    setSending(true);
    setError("");
    const { error: sendError } = await client.auth.resetPasswordForEmail(address, {
      redirectTo: `${siteUrl(origin ?? window.location.origin)}/set-password`,
    });
    setSending(false);
    // Only a lost connection or an address Supabase won't accept get their own message.
    // Everything else (including "too many requests", which only happens for real
    // accounts) gets the same answer, so this page can't reveal who has an account.
    if (sendError && (sendError.name === "AuthRetryableFetchError" || sendError.status === 0))
      return setError("Couldn't reach the server. Check your connection and try again.");
    if (sendError && "code" in sendError && sendError.code === "email_address_invalid")
      return setError("That email address isn't valid.");
    setSentTo(address);
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" subtitle={`If ${sentTo} has an account, we sent it a link to reset the password.`}>
        <p role="status" className="text-sm font-normal text-gray-700">
          It can take a minute. The link works once. Didn&apos;t get it? Check your spam folder, or ask your manager.
        </p>
        <Link href="/login" className="text-sm font-medium text-primary underline">
          Back to sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={send} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reset-email" className="text-sm font-medium text-gray-700">
            Email
          </label>
          <input
            id="reset-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInput}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={sending}>
          {sending ? "Sending…" : "Send reset link"}
        </Button>
        <Link href="/login" className="text-center text-sm font-medium text-primary underline">
          Back to sign in
        </Link>
      </form>
    </AuthCard>
  );
}
