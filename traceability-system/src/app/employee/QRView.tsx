import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import Button from '../../components/ButtonMobile';
import { parseItemId } from "@/lib/qr";
import { newScan, newTrip, newTripStop, scanQueue, type QueuedScan, type QueuedTrip, type QueuedTripStop, type ScanQueue } from "@/lib/scanQueue";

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

    // Every scan belongs to the latest recorded stop.
    const [trip, setTrip] = useState<QueuedTrip | null>(null);
    const [routeSessionId, setRouteSessionId] = useState<string | null>(null);
    const [activeStop, setActiveStop] = useState<QueuedTripStop | null>(null);
    const [nextStopOrder, setNextStopOrder] = useState(1);
    const [stopLabel, setStopLabel] = useState("");
    const [recording, setRecording] = useState(false);
    const [pickingTruck, setPickingTruck] = useState(false);
    // Refs so the camera callback (addBin) always reads the latest values.
    const tripRef = useRef<QueuedTrip | null>(null);
    const routeSessionIdRef = useRef<string | null>(null);
    const activeStopRef = useRef<QueuedTripStop | null>(null);
    const pickingTruckRef = useRef(false);

   function beginPickingTruck() {
        pickingTruckRef.current = true;
        setPickingTruck(true);
        setScanError("");
    }

    const startTrip = useCallback((truckId: string) => {
        const isNewRoute = routeSessionIdRef.current === null;
        const next = newTrip({
            truckItemId: truckId,
            userId,
            companyId,
            routeSessionId: routeSessionIdRef.current ?? undefined,
        });
        routeSessionIdRef.current = next.route_session_id;
        setRouteSessionId(next.route_session_id);
        tripRef.current = next; // set now, so a second camera frame can't start another trip
        activeStopRef.current = null;
        setTrip(next);
        setActiveStop(null);
        setNextStopOrder(1);
        queue.enqueueTrip(next).catch((e: unknown) => {
            tripRef.current = null;
            setTrip(null);
            if (isNewRoute) {
                routeSessionIdRef.current = null;
                setRouteSessionId(null);
            }
            setScanError(`Couldn't save the trip on this device: ${e instanceof Error ? e.message : String(e)}`);
        });
    }, [userId, companyId, queue]);

    function endTrip() {
        tripRef.current = null;
        activeStopRef.current = null;
        setTrip(null);
        setActiveStop(null);
        setNextStopOrder(1);
    }

    function finishRoute() {
        tripRef.current = null;
        routeSessionIdRef.current = null;
        activeStopRef.current = null;
        pickingTruckRef.current = false;
        setTrip(null);
        setRouteSessionId(null);
        setActiveStop(null);
        setPickingTruck(false);
        setNextStopOrder(1);
    }

    async function recordStop() {
        const current = tripRef.current;
        if (!current || recording) return;
        setRecording(true);
        try {
            const stop = newTripStop({
                tripId: current.id,
                order: nextStopOrder,
                label: stopLabel.trim() || `Stop ${nextStopOrder}`,
                userId,
            });
            await queue.enqueueStop(stop);
            activeStopRef.current = stop;
            setActiveStop(stop);
            setNextStopOrder(nextStopOrder + 1);
            setStopLabel("");
            setScanError("");
        } catch {
            setScanError("Couldn't save the stop. Please try again.");
        } finally {
            setRecording(false);
        }
    }


    // Bin QR codes hold the consumer link (/trace/<id>); typed codes can be the bare id.
    const addBin = useCallback((value: string) => {
        const binId = parseItemId(value);
        if (!binId) {
            setScanError("That isn't a bin QR code or bin ID.");
            return false;
        }
        if(pickingTruckRef.current){
            pickingTruckRef.current = false;
            setPickingTruck(false);
            setScanError("");
            startTrip(binId);
            return true;
        }

        if(binId === tripRef.current?.truck_item_id){ return false; }

        const stop = activeStopRef.current;
        if(tripRef.current && !stop){
            setScanError("Record a stop before scanning bins.");
            return false;
        }

        setScanError("");
        setNotice("");
        setLastScannedBin(binId);
        setScannedBins((current) =>
            current.some((scan) => scan.item_id === binId)
                ? current
                : [...current, newScan({ itemId: binId, userId, companyId, tripStopId: stop?.id })],
        );
        return true;
    }, [userId, companyId, startTrip]);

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

            <div className="flex flex-col gap-2">
                {!trip ? (
                    <>
                        <Button variant="secondary" onClick={beginPickingTruck} disabled={pickingTruck}>
                            {pickingTruck
                                ? "Scan the truck's QR code…"
                                : routeSessionId
                                  ? "Start another trip"
                                  : "Start a trip"}
                        </Button>
                        {routeSessionId && (
                            <>
                                <p className="text-center text-xs text-gray-600">
                                    Route in progress. Trips started before you finish the route are grouped together.
                                </p>
                                <Button variant="secondary" onClick={finishRoute}>
                                    Finish route
                                </Button>
                            </>
                        )}
                    </>
                ) : (
                    <>
                        <p className="text-sm font-medium text-gray-900">
                            Trip running · Truck {shortId(trip.truck_item_id)}
                        </p>
                        <input
                            value={stopLabel}
                            onChange={(e) => setStopLabel(e.target.value)}
                            placeholder={`Stop ${nextStopOrder} name (shown to consumers)`}
                            className="min-w-0 rounded-lg border border-gray-300 bg-tertiary px-3.5 py-3 text-base font-normal text-gray-900"
                        />
                        <p className="text-xs text-gray-600">
                            Map locations use the scanned truck’s saved address; this name is a label.
                        </p>
                        <Button variant="secondary" onClick={recordStop} disabled={recording}>
                            {recording ? "Saving stop…" : "Record stop"}
                        </Button>
                        <p className="text-center text-xs font-normal text-gray-600">
                            {activeStop
                                ? `At stop ${activeStop.stop_order}: ${activeStop.label}. Scan bins for this stop.`
                                : "Record a stop before scanning bins."}
                        </p>
                        <Button variant="secondary" onClick={endTrip}>
                            End trip
                        </Button>
                        <p className="text-center text-xs text-gray-600">
                            End this trip to add another truck to the same route, or finish the route to close it.
                        </p>
                        <Button variant="secondary" onClick={finishRoute}>
                            Finish route
                        </Button>
                    </>
                )}
            </div>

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
