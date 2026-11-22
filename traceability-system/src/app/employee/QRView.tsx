import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import Button from '../../components/ButtonMobile';
import { parseItemId } from "@/lib/qr";
import { newRouteSession, newScan, newTrip, newTripStop, scanQueue, type QueuedScan, type QueuedTrip, type QueuedTripStop, type ScanQueue } from "@/lib/scanQueue";
import { supabase } from "@/lib/supabase";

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
type ItemField = { key: string; label: string };

function readLocationName(data: unknown, fields: ItemField[] = []): string {
    if (typeof data !== "object" || data === null) return "";
    const values = data as Record<string, unknown>;
    const locationField = fields.find(
        (field) =>
            field.key.trim().toLowerCase() === "location" ||
            field.key.trim().toLowerCase() === "location_name" ||
            field.label.trim().toLowerCase() === "location name"
    );
    const candidates = [
        values.location,
        values.location_name,
        values["Location Name"],
        locationField ? values[locationField.key] : undefined,
        locationField ? values[locationField.label] : undefined,
    ];
    return candidates.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? "";
}

const ROUTE_SESSION_EVENT = "trace-route-session-change";

function subscribeToRouteSession(onChange: () => void) {
    window.addEventListener(ROUTE_SESSION_EVENT, onChange);
    return () => window.removeEventListener(ROUTE_SESSION_EVENT, onChange);
}

function serverRouteSessionSnapshot() {
    return null;
}

export default function QRViewPage({ userId, companyId, pendingCount, online, onQueued, queue = scanQueue }: QRViewProps) {
    const routeSessionStorageKey = `trace-route-session:${companyId}:${userId}`;
    const getRouteSessionSnapshot = useCallback(
        () => window.sessionStorage.getItem(routeSessionStorageKey),
        [routeSessionStorageKey]
    );
    const routeSessionId = useSyncExternalStore(
        subscribeToRouteSession,
        getRouteSessionSnapshot,
        serverRouteSessionSnapshot
    );

    // One scan per bin, made the moment its code is read: that's the scan's id and
    // its scanned_at time, however long it takes to press Proceed.
    const [scannedBins, setScannedBins] = useState<QueuedScan[]>([]);
    const [lastScannedBin, setLastScannedBin] = useState<string | null>(null);
    const [scanError, setScanError] = useState("");
    const [manualOpen, setManualOpen] = useState(false);
    const [manualCode, setManualCode] = useState("");
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");

    // Product scans link to the current truck location in the active route.
    const [trip, setTrip] = useState<QueuedTrip | null>(null);
    const [activeStop, setActiveStop] = useState<QueuedTripStop | null>(null);
    const [addingLocation, setAddingLocation] = useState(false);
    const addingLocationRef = useRef(false);
    const [finalizingRoute, setFinalizingRoute] = useState(false);
    const [pickingTruck, setPickingTruck] = useState(false);
    // Refs so the camera callback (addBin) always reads the latest values.
    const tripRef = useRef<QueuedTrip | null>(null);
    const routeSessionIdRef = useRef<string | null>(null);
    const activeStopRef = useRef<QueuedTripStop | null>(null);
    const pickingTruckRef = useRef(false);
    const lastTruckAttemptIdRef = useRef<string | null>(null);

   function beginPickingTruck() {
        if (addingLocationRef.current || pickingTruckRef.current) return;
        lastTruckAttemptIdRef.current = null;
        pickingTruckRef.current = true;
        setPickingTruck(true);
        setScanError("");
    }

    function retryTruckScan() {
        lastTruckAttemptIdRef.current = null;
        setScanError("");
    }

    function cancelTruckScan() {
        pickingTruckRef.current = false;
        setPickingTruck(false);
    }

    const startTrip = useCallback(async (truckId: string) => {
        if (addingLocationRef.current) return;
        addingLocationRef.current = true;
        setAddingLocation(true);
        try {
            if (!supabase) throw new Error("The scanning service is unavailable.");
            const { data: truck, error } = await supabase
                .from("items")
                .select("data, item_type_id")
                .eq("id", truckId)
                .single();
            if (error) throw new Error(error.message);
            const { data: itemType, error: itemTypeError } = await supabase
                .from("item_types")
                .select("name")
                .eq("id", truck.item_type_id)
                .single();
            if (itemTypeError) throw new Error(itemTypeError.message);
            const typeName = itemType?.name;
            if (typeof typeName !== "string" || typeName.trim().toLowerCase() !== "truck") {
                throw new Error("This QR code does not belong to a truck.");
            }
            const truckData = truck?.data;
            let locationName = readLocationName(truckData);
            if (!locationName) {
                const { data: fields, error: fieldsError } = await supabase
                    .from("field_definitions")
                    .select("key, label")
                    .eq("item_type_id", truck.item_type_id);
                if (fieldsError) throw new Error(fieldsError.message);
                locationName = readLocationName(truckData, (fields ?? []) as ItemField[]);
            }
            if (!locationName) {
                throw new Error('No location name was found in the truck item data (expected the "location" / "Location Name" field).');
            }

            let existingRouteSessionId =
            routeSessionIdRef.current ?? window.sessionStorage.getItem(routeSessionStorageKey);
            if (!existingRouteSessionId) {
                const route = newRouteSession({ userId, companyId });
                await queue.enqueueRouteSession(route);
                existingRouteSessionId = route.id;
                routeSessionIdRef.current = route.id;
                window.sessionStorage.setItem(routeSessionStorageKey, route.id);
                window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
            }
            const nextTrip = newTrip({
                truckItemId: truckId,
                userId,
                companyId,
                routeSessionId: existingRouteSessionId,
            });
            await queue.enqueueTrip(nextTrip);
            const stop = newTripStop({
                tripId: nextTrip.id,
                order: 1,
                label: locationName,
                userId,
            });
            await queue.enqueueStop(stop);
            tripRef.current = nextTrip;
            activeStopRef.current = stop;
            setTrip(nextTrip);
            setActiveStop(stop);
            pickingTruckRef.current = false;
            setPickingTruck(false);
            setNotice(`${locationName} added to this route.`);
            onQueued();
        } catch (error) {
            setScanError(`Couldn't add this truck location: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            addingLocationRef.current = false;
            setAddingLocation(false);
        }
    }, [userId, companyId, queue, routeSessionStorageKey, onQueued]);

    async function finishRoute() {
        const id = routeSessionIdRef.current ?? window.sessionStorage.getItem(routeSessionStorageKey);
        if (!id || finalizingRoute || addingLocationRef.current || pickingTruckRef.current) return;
        setFinalizingRoute(true);
        setScanError("");
        const toSave = scannedBins;
        const savedScanIds = new Set<string>();
        try {
            for (const scan of toSave) {
                await queue.enqueue(scan);
                savedScanIds.add(scan.id);
            }
            await queue.finalizeRouteSession(id, new Date().toISOString());
            onQueued();
            setScannedBins((current) => current.filter((scan) => !savedScanIds.has(scan.id)));
            setLastScannedBin((last) =>
                toSave.some((scan) => scan.item_id === last && savedScanIds.has(scan.id)) ? null : last
            );
            tripRef.current = null;
            routeSessionIdRef.current = null;
            window.sessionStorage.removeItem(routeSessionStorageKey);
            window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
            activeStopRef.current = null;
            pickingTruckRef.current = false;
            setTrip(null);
            setActiveStop(null);
            setPickingTruck(false);
            setNotice("Route finalized. Its trace map is now available.");
        } catch (error) {
            setScanError(`Couldn't finalize this route: ${error instanceof Error ? error.message : String(error)}`);
            setScannedBins((current) => current.filter((scan) => !savedScanIds.has(scan.id)));
            setLastScannedBin((last) =>
                toSave.some((scan) => scan.item_id === last && savedScanIds.has(scan.id)) ? null : last
            );
        } finally {
            setFinalizingRoute(false);
        }
    }


    // Bin QR codes hold the consumer link (/trace/<id>); typed codes can be the bare id.
    const addBin = useCallback((value: string) => {
        const binId = parseItemId(value);
        if (!binId) {
            setScanError("That isn't a bin QR code or bin ID.");
            return false;
        }
        if (addingLocationRef.current) return false;
        if(pickingTruckRef.current){
            if (lastTruckAttemptIdRef.current === binId) return false;
            lastTruckAttemptIdRef.current = binId;
            setScanError("");
            void startTrip(binId);
            return true;
        }

        if(binId === tripRef.current?.truck_item_id){ return false; }

        const stop = activeStopRef.current;
        if (routeSessionId && !stop) {
            setScanError("Scan a truck location before scanning bins in this route.");
            return false;
        }
        if(tripRef.current && !stop){
            setScanError("Record a stop before scanning bins.");
            return false;
        }

        setScanError("");
        setNotice("");
        setLastScannedBin(binId);
        setScannedBins((current) =>
            current.some(
                (scan) =>
                    scan.item_id === binId &&
                    scan.trip_stop_id === (stop?.id ?? null)
            )
                ? current
                : [...current, newScan({ itemId: binId, userId, companyId, tripStopId: stop?.id })],
        );
        return true;
    }, [userId, companyId, routeSessionId, startTrip]);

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
                {!routeSessionId ? (
                    <>
                        <Button variant="secondary" onClick={beginPickingTruck} disabled={pickingTruck || addingLocation}>
                            {addingLocation || pickingTruck ? "Scan the first truck location…" : "Start route"}
                        </Button>
                    </>
                ) : (
                    <>
                        {trip && activeStop && (
                            <p className="text-sm font-medium text-gray-900">
                                Current location · {activeStop.label}
                            </p>
                        )}
                        <Button variant="secondary" onClick={beginPickingTruck} disabled={pickingTruck || addingLocation}>
                            {pickingTruck || addingLocation ? "Scan the next truck location…" : "Add location"}
                        </Button>
                        <p className="text-center text-xs text-gray-600">
                            Each truck scan adds its saved location name and address in route order.
                        </p>
                        <Button variant="secondary" onClick={finishRoute} disabled={finalizingRoute || pickingTruck || addingLocation}>
                            {finalizingRoute ? "Finalizing route…" : "Finish route"}
                        </Button>
                    </>
                )}
            </div>

            {scanError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                    {scanError}
                </p>
            )}
            {pickingTruck && !addingLocation && (
                <div className="flex flex-col gap-2">
                    <Button variant="secondary" onClick={retryTruckScan}>
                        Retry truck scan
                    </Button>
                    <Button variant="secondary" onClick={cancelTruckScan}>
                        Cancel truck scan
                    </Button>
                </div>
            )}

            <div className="flex items-center justify-center gap-2">
                <p className="text-xl font-bold text-gray-900">
                    {scannedBins.length}{" "}
                    {scannedBins.length === 1 ? "Scan" : "Scans"}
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
