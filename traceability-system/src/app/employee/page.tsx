"use client";

import { useState } from "react";
import HistoryView from "./HistoryView";
import QRView from "./QRView";
import SettingsView from "./SettingsView";

type Tab = "history" | "qr" | "settings";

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

export default function EmployeePage() {
    const [tab, setTab] = useState<Tab>("qr");

    // TODO: Replace with the signed-in user's initials. Backend should provide this information after login, and it should be stored in a global state or context for access throughout the app.
    const initials = "JD";

    return (
        <div className ="flex h-dvh flex-col bg-gray-100 text-gray-900">
            <header className="flex shrink-0 items-center justify-between border-b border-gray-200 bg-tertiary px-5 py-3.5">
                <span className="text-primary text-2xl font-bold">
                    Langers
                </span>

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
            </header>

            <main className="min-h-0 flex-1 overflow-y-auto p-5">
                {tab === "history" && <HistoryView />}
                {tab === "qr" && <QRView />}
                {tab === "settings" && <SettingsView />}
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
                                    ? "bg-emerald-700 text-tertiary font-semibold"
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
