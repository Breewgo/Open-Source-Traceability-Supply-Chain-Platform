"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import Button from "@/components/ButtonMobile";
import Card from "@/components/MobileCard";
import { homePathFor, useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

const inputClasses = `
    w-full rounded-lg border border-gray-300
    bg-tertiary px-3.5 py-3
    text-gray-900 text-base font-normal
`;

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

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError("");
        if (!client) return setError("Supabase isn't configured. Copy .env.example to .env.local.");
        if (!email || !password) return setError("Enter your email and password.");
        if (typeof navigator !== "undefined" && navigator.onLine === false)
            return setError("You're offline. Connect once to log in; after that you'll stay signed in offline.");
        setSubmitting(true);
        const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
        setSubmitting(false);
        if (authError)
            setError(
                authError.code === "user_banned" || /banned/i.test(authError.message)
                    ? "This account was removed from the team. Ask your manager if you need access again."
                    : authError.message
            );
        // On success useSession picks up the new session and the effect above redirects.
    }

    const noProfile = !loading && session && !profile;
    const message =
        error || (noProfile ? "Signed in, but this account doesn't have access. Ask your manager to invite you." : "");

    return (
        <main className="flex flex-col bg-primary min-h-screen px-5">
            <div className="flex flex-1 items-center justify-center py-8 lg:py-64">
                <div className="flex w-full max-w-md flex-col items-center gap-4 lg:scale-150">
                    <h1 className="text-tertiary text-4xl font-bold">
                        Langers
                    </h1>
                    <form onSubmit={handleSubmit} noValidate className="w-full">
                        <Card>
                            <div className="flex flex-col gap-1">
                                <h2 className="text-gray-900 text-xl font-bold">
                                    Sign In
                                </h2>
                                <p className="text-gray-600 text-sm font-normal">
                                    Enter your email and password to continue.
                                </p>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="email" className="text-gray-700 text-sm font-medium">
                                    Email
                                </label>
                                <input
                                    id="email"
                                    name="email"
                                    type="email"
                                    placeholder="you@farm.com"
                                    autoComplete="username"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className={inputClasses}
                                />
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="password" className="text-gray-700 text-sm font-medium">
                                    Password
                                </label>
                                <input
                                    id="password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className={inputClasses}
                                />
                            </div>

                            <Link href="/forgot-password" className="-mt-2 self-end text-sm font-medium text-primary underline">
                                Forgot password?
                            </Link>

                            {message && (
                                <p role="alert" className="text-sm font-medium text-red-700">
                                    {message}
                                </p>
                            )}

                            <Button type="submit" disabled={submitting}>
                                {submitting ? "Logging in…" : "Login"}
                            </Button>
                        </Card>
                    </form>
                    <p className="text-center text-tertiary text-sm font-normal">
                        Accounts are created by your manager.
                    </p>
                    <footer className="text-center text-tertiary text-sm">
                        © 2026 Langer Farms
                    </footer>
                </div>
            </div>
        </main>
    );
}
