"use client";

import type { SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "../../components/ButtonMobile";
import Card from "../../components/MobileCard";

export default function LoginPage() {
    const router = useRouter();

    function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault(); // Stops the default page reload/submission

        // const formData = new FormData(event.currentTarget);

        // const username = formData.get("username");
        // const password = formData.get("password");

        // TODO: Authenticate with your backend using these values.
        // Only redirect after the backend confirms login succeeded.

        // For testing navigation only:
        router.replace("/employee");
    }

    return (
        <main className="flex flex-col bg-primary min-h-screen px-5">
            <div className="flex flex-1 items-center justify-center py-8 lg:py-64">
                <div className="flex w-full max-w-md flex-col items-center gap-4 lg:scale-150">
                    <h1 className="text-tertiary text-4xl font-bold">
                        Langers
                    </h1>
                    <form onSubmit={handleSubmit}>
                        <Card>
                            <div className="flex flex-col gap-1">
                                <h2 className="text-gray-900 text-xl font-bold">
                                    Sign In
                                </h2>

                                <p className="text-gray-600 text-sm font-normal">
                                    Enter your username and password to continue.
                                </p>
                            </div>
                            {/* This is for the Username, change based on what we need to properly submit to form for backend.*/}
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="username"
                                    className="text-gray-700 text-sm font-medium"
                                >
                                    Username
                                </label>

                                <input
                                    id="username"
                                    name="username"
                                    type="text"
                                    placeholder="johndoe"
                                    autoComplete="username"
                                    required
                                    className="
                        w-full rounded-lg border border-gray-300
                        bg-tertiary px-3.5 py-3
                        text-gray-900 text-base font-normal
                    "
                                />
                            </div>

                            {/* This is for the Password, change based on what we need to properly submit to form for backend.*/}
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="password"
                                    className="text-gray-700 text-sm font-medium"
                                >
                                    Password
                                </label>

                                <input
                                    id="password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    required
                                    className="
                        w-full rounded-lg border border-gray-300
                        bg-tertiary px-3.5 py-3
                        text-gray-900 text-base font-normal
                    "
                                />
                            </div>

                            <Button type="submit">Login</Button>
                        </Card>
                    </form>
                    <footer className="text-center text-tertiary text-sm">
                        © 2026 Langer Farms
                    </footer>
                </div>
            </div>
        </main>
    )
}
