import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useState } from "react";
import Button from '../../components/ButtonMobile';
import { parseItemId } from "@/lib/qr";
import { newScan, scanQueue, type QueuedScan, type ScanQueue } from "@/lib/scanQueue";

const ExpoQRScanner = dynamic(
    () => import("../../components/ExpoQRScanner"),
    { ssr: false },
);

type QRViewProps = {
    userId: string;
    companyId: string;
    pendingCount: number;
    online: boolean;
    onQueued: () => void; // ask the app to sync right away
    queue?: ScanQueue; // for tests
};

const shortId = (id: string) => id.slice(-6);

export default function QRViewPage({ userId, companyId, pendingCount, online, onQueued, queue = scanQueue }: QRViewProps) {
    // One scan per bin, made the moment its code is read: that's the scan's id and
    // its scanned_at time, however long it takes to press Proceed.
    const [scannedBins, setScannedBins] = useState<QueuedScan[]>([]);
    const [lastScannedBin, setLastScannedBin] = useState<string | null>(null);
    const [scanError, setScanError] = useState("");
    const [manualOpen, setManualOpen] = useState(false);
    const [manualCode, setManualCode] = useState("");
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");
    // 4.2 functionality for trips
    const [activeTripId, setActiveTripId] = useState<string | null>(null);
    const [activeStop, setActiveStop] = useState<QueuedTripStop | null>(null);
    const [nextStopOrder, setNextStopOrder] = useState(1);

    async function recordStop(){
        if(!activeTripId) return;

        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject);
        });

        const stop = newTripStop({
            tripId: activeTripId,
            order: nextStopOrder,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
        });

        await queue.enqueueStop(stop);
        setActiveStop(stop);
        setNextStopOrder(nextStopOrder + 1);
    }

    // Bin QR codes hold the consumer link (/trace/<id>); typed codes can be the bare id.
    const addBin = useCallback((value: string) => {
        const binId = parseItemId(value);
        if (!binId) {
            setScanError("That isn't a bin QR code or bin ID.");
            return false;
        }
        setScanError("");
        setNotice("");
        setLastScannedBin(binId);
        setScannedBins((current) =>
            current.some((scan) => scan.item_id === binId)
                ? current
                : [...current, newScan({ itemId: binId, userId, companyId })],
        );
        return true;
    }, [userId, companyId]);

    function handleManualAdd() {
        if (addBin(manualCode)) setManualCode("");
    }

    // Proceed: every scanned bin is saved on the device first, then synced. Only the
    // bins that were saved leave the list, so a bin scanned while saving stays, and
    // pressing Proceed again after an error saves the rest with the same scan ids.
    async function handleProceed() {
        const toSave = scannedBins;
        if (toSave.length === 0) return;
        setSaving(true);
        const saved = new Set<string>();
        try {
            for (const scan of toSave) {
                await queue.enqueue(scan);
                saved.add(scan.id);
            }
            const n = saved.size;
            setNotice(`${n} ${n === 1 ? "scan" : "scans"} saved on this device.`);
            onQueued();
        } catch (e) {
            setScanError(`Couldn't save on this device: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setScannedBins((current) => current.filter((scan) => !saved.has(scan.id)));
            setLastScannedBin((last) => (toSave.some((scan) => scan.item_id === last && saved.has(scan.id)) ? null : last));
            setSaving(false);
        }
    }

    return (
        <section className={`flex flex-col gap-4`}>
            <div className={`flex flex-col gap-1`}>
                <p className ={`text-xs font-medium text-gray-600`}>
                    Employee / QR
                </p>
                <h1 className={`text-2xl font-bold text-gray-900`}>
                    QR scanning
                </h1>
            </div>
            {/* Scan types (harvesting, trucks, ...) come with item linking (#25). Harvesting is the only one for now. */}

            <div className={`flex items-center gap-2.5`}>
                <div className={`inline-flex items-center gap-1.5 rounded-lg bg-tertiary px-3 py-2 outline-1 outline-gray-300`}>
                    <span className="size-2 rounded-sm bg-emerald-700"/>
                    <span className={`text-sm font-semibold text-gray-900`}>
                        Harvesting
                    </span>
                </div>

                <p className="text-sm font-normal text-gray-600">
                    Expecting bin scan
                </p>
            </div>

            <figure className="flex flex-col items-center gap-3.5 overflow-hidden rounded-xl bg-gray-900 pt-6 pb-5">
                <div className="h-52 w-60 overflow-hidden rounded-[10px] bg-neutral-800">
                    <ExpoQRScanner onScan={addBin} />
                </div>

                <figcaption
                    aria-live="polite"
                    className="max-w-full px-4 text-center text-xs font-normal break-words text-gray-300"
                >
                    {lastScannedBin
                        ? `QR code detected · Bin ${shortId(lastScannedBin)}`
                        : "Point the camera at a bin QR code"}
                </figcaption>
            </figure>

            {scanError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                    {scanError}
                </p>
            )}

            <div className="flex items-center justify-center gap-2">
                <p className="text-xl font-bold text-gray-900">
                    {scannedBins.length}{" "}
                    {scannedBins.length === 1 ? "Bin" : "Bins"}
                </p>

                <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900">
                    Scanned
                </span>
            </div>

            {scannedBins.length > 0 && (
                <ul aria-label="Scanned bins" className="flex flex-wrap justify-center gap-2">
                    {scannedBins.map(({ id, item_id }) => (
                        <li key={id} className="rounded-full bg-tertiary px-3 py-1 text-xs font-semibold text-gray-700 outline-1 outline-gray-300">
                            Bin {shortId(item_id)}
                        </li>
                    ))}
                </ul>
            )}

            <Button onClick={handleProceed} disabled={scannedBins.length === 0 || saving}>
                {saving ? "Saving…" : "Proceed"}
            </Button>

            {manualOpen ? (
                <div className="flex flex-col gap-2">
                    <label htmlFor="manual-bin" className="text-sm font-medium text-gray-700">
                        Bin ID or trace link
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="manual-bin"
                            value={manualCode}
                            onChange={(e) => setManualCode(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleManualAdd()}
                            autoCapitalize="none"
                            autoCorrect="off"
                            placeholder="Type the ID printed under the QR code"
                            className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-tertiary px-3.5 py-3 text-base font-normal text-gray-900"
                        />
                        <Button size="sm" variant="secondary" onClick={handleManualAdd}>
                            Add
                        </Button>
                    </div>
                </div>
            ) : (
                <Button variant={`secondary`} onClick={() => setManualOpen(true)}>
                    Enter bin ID manually
                </Button>
            )}

            <Link
                href="/items/new"
                className="text-center text-sm font-semibold text-primary underline"
            >
                Register a new item and print its QR code
            </Link>

            {notice && <p className="text-center text-sm font-medium text-green-800">{notice}</p>}

            <p className="text-center text-xs font-normal text-gray-600">
                {online ? "Online" : "Offline"} ·{" "}
                {pendingCount === 0 ? "All scans synced" : `${pendingCount} waiting to sync`}
            </p>
        </section>
    );
}
