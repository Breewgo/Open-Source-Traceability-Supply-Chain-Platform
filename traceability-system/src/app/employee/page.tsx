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



export default function EmployeePage() {
    const [tab, setTab] = useState<Tab>("qr");
    return (
        <div className ="flex h-dvh flex-col bg-gray-100 text-gray-900">
            <header className = "bg-tertiary p-5 text-primary text-2xl font-bold">
                Langers
            </header>

            <main className="min-h-0 flex-1 overflow-y-auto p-5">
                {tab === "history" && <HistoryView />}
                {tab === "qr" && <QRView />}
                {tab === "settings" && <SettingsView />}
            </main>

            <nav className = "flex gap-2 bg-primary p-3">
                <button type="button" onClick={() => setTab("history")}>
                    History
                </button>
                <button type="button" onClick={() => setTab("qr")}>
                    QR
                </button>
                <button type="button" onClick={() => setTab("settings")}>
                    Settings
                </button>
            </nav>

        </div>
    )
}
