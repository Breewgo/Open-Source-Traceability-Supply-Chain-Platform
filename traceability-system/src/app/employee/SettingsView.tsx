import { useState } from "react";
import Button from "../../components/ButtonMobile";
import { scanSoundOn, setScanSound } from "@/lib/scanFeedback";
import type { Profile } from "@/lib/session";

type SettingsViewProps = {
    profile: Profile;
    online: boolean;
    pendingCount: number;
    syncing: boolean;
    lastError: string | null;
    onSyncNow: () => void;
    onSignOut: () => void;
};

// Who's signed in, connection state, and complete linking batches waiting to upload.
export default function SettingsViewPage({ profile, online, pendingCount, syncing, lastError, onSyncNow, onSignOut }: SettingsViewProps) {
    const [sound, setSound] = useState(scanSoundOn);
    return (
        <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
                <p className="text-xs font-medium text-gray-600">Employee / Settings</p>
                <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
            </div>

            <dl className="flex flex-col gap-3 rounded-xl bg-tertiary p-4 outline-1 outline-gray-300">
                <div className="flex justify-between">
                    <dt className="text-sm font-normal text-gray-600">Signed in as</dt>
                    <dd className="text-sm font-semibold text-gray-900">{profile.full_name || "Unknown"}</dd>
                </div>
                <div className="flex justify-between">
                    <dt className="text-sm font-normal text-gray-600">Role</dt>
                    <dd className="text-sm font-semibold capitalize text-gray-900">{profile.role}</dd>
                </div>
                <div className="flex justify-between">
                    <dt className="text-sm font-normal text-gray-600">Connection</dt>
                    <dd className="text-sm font-semibold text-gray-900">{online ? "Online" : "Offline"}</dd>
                </div>
                <div className="flex justify-between">
                    <dt className="text-sm font-normal text-gray-600">Batches waiting to upload</dt>
                    <dd className="text-sm font-semibold text-gray-900">{pendingCount}</dd>
                </div>
            </dl>

            <label className="flex items-center justify-between gap-4 rounded-xl bg-tertiary p-4 outline-1 outline-gray-300">
                <span>
                    <span className="block text-sm font-semibold text-gray-900">Beep when scanning</span>
                    <span className="block text-xs font-normal text-gray-600">The phone also vibrates on each scan, if it can.</span>
                </span>
                <input
                    type="checkbox"
                    role="switch"
                    className="h-6 w-6 accent-primary"
                    checked={sound}
                    onChange={(event) => {
                        setSound(event.target.checked);
                        setScanSound(event.target.checked);
                    }}
                />
            </label>

            {lastError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                    Last sync problem: {lastError}
                </p>
            )}

            {pendingCount > 0 && (
                <Button variant="secondary" onClick={onSyncNow} disabled={syncing || !online}>
                    {syncing ? "Syncing…" : "Sync now"}
                </Button>
            )}

            <Button onClick={onSignOut}>Log out</Button>
        </section>
    );
}
