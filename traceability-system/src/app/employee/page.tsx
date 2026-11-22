"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import { supabase } from "@/lib/supabase";
import { signOut, type Profile } from "@/lib/session";
import { linkQueueFor } from "@/lib/linkQueue";
import { scanQueueFor } from "@/lib/scanQueue";
import type { ScansClient } from "@/lib/syncScans";
import { useLinkSync } from "@/lib/useLinkSync";
import { useOnline, useScanSync } from "@/lib/useScanSync";
import HelpView from "./HelpView";
import HistoryView from "./HistoryView";
import QRView from "./QRView";
import SettingsView from "./SettingsView";

type Tab = "history" | "qr" | "settings";
type Screen = Tab | "help"; // Help opens from the header, not the tab bar

const tabs: { id: Tab; label: string}[] = [
    { id: "history", label: "History" },
    { id: "qr", label: "QR" },
    { id: "settings", label: "Settings" },
];

// NavIcon to match High Fidelity design logos for Navigation bar.
function NavIcon({ tab }: { tab: Tab }) {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-5"
            aria-hidden="true"
        >
            {tab === "history" && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                </>
            )}

            {tab === "qr" && (
                <>
                    <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
                    <rect x="8" y="8" width="8" height="8" rx="1" />
                </>
            )}

            {tab === "settings" && (
                <>
                    <circle cx="12" cy="12" r="3" />
                    <path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z" />
                </>
            )}
        </svg>
    );
}

// Employee Field App. Signed-in users only; admins can use it too.
export default function EmployeePage() {
    return (
        <RequireRole>
            {({ session, profile }) => <EmployeeApp userId={session.user.id} profile={profile} />}
        </RequireRole>
    );
}

function initialsOf(name: string | null) {
    const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
    return (parts.length ? parts.slice(0, 2).map((p) => p[0]) : ["?"]).join("").toUpperCase();
}

function EmployeeApp({ userId, profile }: { userId: string; profile: Profile }) {
    const router = useRouter();
    const [tab, setTab] = useState<Screen>("qr");
    const [beforeHelp, setBeforeHelp] = useState<Tab>("qr");
    // Leaving Help removes the focused Back button; put focus back on the "?" button.
    const helpButtonRef = useRef<HTMLButtonElement>(null);
    const returnFocusToHelp = useRef(false);
    useEffect(() => {
        if (tab !== "help" && returnFocusToHelp.current) {
            returnFocusToHelp.current = false;
            helpButtonRef.current?.focus();
        }
    }, [tab]);
    function leaveHelp() {
        returnFocusToHelp.current = true;
        setTab(beforeHelp);
    }
    // One sync loop for the whole app; every tab reads the same queue state.
    const queue = useMemo(() => linkQueueFor(userId, profile.company_id), [userId, profile.company_id]);
    const sync = useLinkSync({ queue, client: supabase });
    const routeQueue = useMemo(() => scanQueueFor(userId), [userId]);
    const routeSync = useScanSync({ queue: routeQueue, client: supabase as unknown as ScansClient | null });
    const online = useOnline();
    const initials = initialsOf(profile.full_name);

    async function handleSignOut() {
        await signOut();
        router.replace("/login");
    }

    return (
        <div className ="flex h-dvh flex-col bg-[#d9d9d9] text-gray-900">
            <header className="flex shrink-0 items-center justify-between border-b border-gray-200 bg-tertiary px-5 py-3.5">
                <span className="text-primary text-2xl font-bold">
                    Langers
                </span>

                <div className="flex items-center gap-2">
                    <button
                        ref={helpButtonRef}
                        type="button"
                        onClick={() => {
                            if (tab !== "help") setBeforeHelp(tab);
                            setTab("help");
                        }}
                        aria-label="Help"
                        aria-pressed={tab === "help"}
                        className={`
                            flex size-9 items-center justify-center
                            rounded-full border-2 border-primary
                            text-base font-bold
                            focus-visible:outline-2
                            focus-visible:outline-offset-2
                            focus-visible:outline-primary
                            ${tab === "help" ? "bg-emerald-50 text-primary ring-2 ring-emerald-600/30" : "text-primary"}
                        `}
                    >
                        ?
                    </button>
                    {profile.role === "admin" && (
                        <button
                            type="button"
                            onClick={() => router.push("/admin")}
                            className="rounded-lg border border-primary px-3 py-1.5 text-sm font-semibold text-primary"
                        >
                            Management
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setTab("settings")}
                        aria-label="Open account settings"
                        className={`
                            flex size-9 items-center justify-center
                            rounded-full bg-primary text-tertiary
                            text-sm font-semibold
                            focus-visible:outline-2
                            focus-visible:outline-offset-2
                            focus-visible:outline-primary
                        `}
                    >
                        {initials}
                    </button>
                </div>
            </header>

            <main className="min-h-0 flex-1 overflow-y-auto p-5">
                {tab === "history" && <HistoryView pending={sync.pending} online={online} onRetry={async (id) => {
                    await queue.retry(id);
                    await sync.syncNow();
                }} />}
                {tab === "help" && (supabase ? (
                    <HelpView client={supabase} online={online} onBack={leaveHelp} />
                ) : (
                    <section className="flex flex-col gap-3">
                        <button type="button" onClick={leaveHelp} className="self-start text-sm font-semibold text-primary">
                            <span aria-hidden="true">←</span> Back
                        </button>
                        <p className="text-gray-700">Help isn&apos;t available right now. Ask your admin in person.</p>
                    </section>
                ))}
                {tab === "qr" && (
                    <QRView
                        client={supabase!}
                        pendingCount={sync.pending.length}
                        online={online}
                        onQueued={sync.syncNow}
                        queue={queue}
                        syncError={sync.lastError}
                        routeQueue={routeQueue}
                        routePendingCount={routeSync.pending.length}
                        routeSyncError={routeSync.lastResult?.error}
                        onRouteQueued={routeSync.syncNow}
                    />
                )}
                {tab === "settings" && (
                    <SettingsView
                        profile={profile}
                        online={online}
                        pendingCount={sync.pending.length}
                        syncing={sync.syncing}
                        lastError={sync.lastError}
                        onSyncNow={sync.syncNow}
                        onSignOut={handleSignOut}
                    />
                )}
            </main>

            <nav
                aria-label="Employee Navigation"
                /* pb-[] is to keep navigation buttons away from the phone's button home indicator, like prevent the button being outside in a unsafe area.*/
                className={`
                    shrink-0 bg-primary px-4 pt-2
                    pb-[max(0.5rem,env(safe-area-inset-bottom))]
                    `}
            >
                <div className="flex gap-2">
                    {tabs.map((item) => {
                        const active = tab === item.id;

                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setTab(item.id)}
                                aria-current={active ? "page" : undefined}
                                className={`
                                    flex min-h-12 flex-1 flex-col
                                    items-center justify-center
                                    gap-1 rounded-[10px] py-1.5
                                    transition-colors
                                    focus-visible:outline-2
                                    focus-visible:outline-white
                                    ${active
                                    ? "bg-[#286b50] text-tertiary font-semibold"
                                    : "text-stone-300 font-medium hover:bg-white/10"
                                }
                                `}
                            >
                                <NavIcon tab={item.id} />
                                <span className="text-xs">
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>

        </div>
    )
}
