import type { QueuedScan } from "@/lib/scanQueue";

// Scans on this device that haven't reached the server yet. Synced scans show
// up for admins under Trace Data on the dashboard; a full per-employee history is Sprint 2.
export default function HistoryViewPage({ pending, online }: { pending: QueuedScan[]; online: boolean }) {
    return (
        <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
                <p className="text-xs font-medium text-gray-600">Employee / History</p>
                <h1 className="text-2xl font-bold text-gray-900">Waiting to sync</h1>
            </div>

            {pending.length === 0 ? (
                <p className="text-sm font-normal text-gray-600">All your scans have reached the server.</p>
            ) : (
                <>
                    {!online && (
                        <p className="text-sm font-normal text-gray-600">
                            You&apos;re offline. These are safe on this device and will sync when you reconnect.
                        </p>
                    )}
                    <ul className="flex flex-col gap-2">
                        {pending.map((s) => (
                            <li key={s.id} className="rounded-lg bg-tertiary px-4 py-3 outline-1 outline-gray-300">
                                <p className="font-semibold text-gray-900">Bin {s.item_id.slice(-6)}</p>
                                <p className="text-xs font-normal text-gray-600">
                                    Scanned {new Date(s.scanned_at).toLocaleString()}
                                    {s.last_error ? ` · last try failed: ${s.last_error}` : ""}
                                </p>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}
