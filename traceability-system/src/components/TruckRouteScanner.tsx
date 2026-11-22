"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import Button from "@/components/ButtonMobile";
import { ErrorText, Input, Label, Muted } from "@/components/ui";
import { newRouteSession, newScan, newTrip, newTripStop, type QueuedScan, type QueuedTrip, type QueuedTripStop, type ScanQueue } from "@/lib/scanQueue";
import { parseItemId } from "@/lib/qr";
import type { SupabaseClient } from "@supabase/supabase-js";

const ExpoQRScanner = dynamic(() => import("@/components/ExpoQRScanner"), { ssr: false });
const ROUTE_SESSION_EVENT = "trace-route-session-change";
type Props = {
  active: boolean;
  client: SupabaseClient;
  userId: string;
  companyId: string;
  queue: ScanQueue;
  pendingCount: number;
  syncError?: string | null;
  online: boolean;
  onQueued: () => void;
  onBack: () => void;
};
type ItemField = { key: string; label: string };

function readLocationName(data: unknown, fields: ItemField[] = []) {
  if (typeof data !== "object" || data === null) return "";
  const values = data as Record<string, unknown>;
  const field = fields.find(
    (candidate) =>
      ["location", "location_name"].includes(candidate.key.trim().toLowerCase()) ||
      candidate.label.trim().toLowerCase() === "location name"
  );
  return [
    values.location,
    values.location_name,
    values["Location Name"],
    field ? values[field.key] : undefined,
    field ? values[field.label] : undefined,
  ].find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim() ?? "";
}

function subscribe(onChange: () => void) {
  window.addEventListener(ROUTE_SESSION_EVENT, onChange);
  return () => window.removeEventListener(ROUTE_SESSION_EVENT, onChange);
}

function serverSnapshot() {
  return null;
}

export default function TruckRouteScanner({
  active,
  client,
  userId,
  companyId,
  queue,
  pendingCount,
  syncError,
  online,
  onQueued,
  onBack,
}: Props) {
  const storageKey = `trace-route-session:${companyId}:${userId}`;
  const getSnapshot = useCallback(() => window.sessionStorage.getItem(storageKey), [storageKey]);
  const routeId = useSyncExternalStore(subscribe, getSnapshot, serverSnapshot);
  const [trip, setTrip] = useState<QueuedTrip | null>(null);
  const [stop, setStop] = useState<QueuedTripStop | null>(null);
  const [scans, setScans] = useState<QueuedScan[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [manualId, setManualId] = useState("");
  const [pickingTruck, setPickingTruck] = useState(false);
  const [loadingTruck, setLoadingTruck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const loadingRef = useRef(false);
  const pickingRef = useRef(false);
  const lastTruckId = useRef<string | null>(null);
  const tripRef = useRef<QueuedTrip | null>(null);
  const stopRef = useRef<QueuedTripStop | null>(null);

  function chooseTruck() {
    if (loadingRef.current || pickingRef.current) return;
    lastTruckId.current = null;
    pickingRef.current = true;
    setPickingTruck(true);
    setError("");
  }

  function cancelTruckSelection() {
    pickingRef.current = false;
    setPickingTruck(false);
  }

  const addTruck = useCallback(async (id: string) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoadingTruck(true);
    try {
      const { data: truck, error: truckError } = await client
        .from("items")
        .select("data, item_type_id")
        .eq("id", id)
        .single();
      if (truckError) throw new Error(truckError.message);
      const { data: type, error: typeError } = await client
        .from("item_types")
        .select("name")
        .eq("id", truck.item_type_id)
        .single();
      if (typeError) throw new Error(typeError.message);
      if (typeof type?.name !== "string" || type.name.trim().toLowerCase() !== "truck") {
        throw new Error("This QR code does not belong to a truck.");
      }

      let locationName = readLocationName(truck.data);
      if (!locationName) {
        const { data: fields, error: fieldsError } = await client
          .from("field_definitions")
          .select("key, label")
          .eq("item_type_id", truck.item_type_id);
        if (fieldsError) throw new Error(fieldsError.message);
        locationName = readLocationName(truck.data, (fields ?? []) as ItemField[]);
      }
      if (!locationName) {
        throw new Error('No location name was found in the truck item data (expected the "location" / "Location Name" field).');
      }

      let routeSessionId = window.sessionStorage.getItem(storageKey);
      if (!routeSessionId) {
        const route = newRouteSession({ userId, companyId });
        await queue.enqueueRouteSession(route);
        routeSessionId = route.id;
        window.sessionStorage.setItem(storageKey, route.id);
        window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
      }
      const nextTrip = newTrip({ truckItemId: id, userId, companyId, routeSessionId });
      await queue.enqueueTrip(nextTrip);
      const nextStop = newTripStop({ tripId: nextTrip.id, order: 1, label: locationName, userId });
      await queue.enqueueStop(nextStop);
      tripRef.current = nextTrip;
      stopRef.current = nextStop;
      setTrip(nextTrip);
      setStop(nextStop);
      pickingRef.current = false;
      setPickingTruck(false);
      setNotice(`${locationName} added to this route.`);
      setError("");
      onQueued();
    } catch (cause) {
      setError(`Couldn't add this truck location: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      loadingRef.current = false;
      setLoadingTruck(false);
    }
  }, [client, companyId, onQueued, queue, storageKey, userId]);

  const scan = useCallback((value: string) => {
    const id = parseItemId(value);
    if (!id) {
      setError("That isn't an item QR code or UUID.");
      return false;
    }
    if (loadingRef.current) return false;
    if (pickingRef.current) {
      if (lastTruckId.current === id) return false;
      lastTruckId.current = id;
      setError("");
      void addTruck(id);
      return true;
    }
    if (id === tripRef.current?.truck_item_id) return false;
    if (routeId && !stopRef.current) {
      setError("Scan a truck location before scanning bins in this route.");
      return false;
    }
    const next = newScan({
      itemId: id,
      userId,
      companyId,
      tripStopId: stopRef.current?.id ?? null,
    });
    setScans((current) =>
      current.some((item) => item.item_id === id && item.trip_stop_id === next.trip_stop_id)
        ? current
        : [...current, next]
    );
    setError("");
    setNotice("");
    return true;
  }, [addTruck, companyId, routeId, userId]);

  function addManual() {
    if (scan(manualId)) setManualId("");
  }

  async function saveScans() {
    if (scans.length === 0 || saving) return;
    const pending = scans;
    const saved = new Set<string>();
    setSaving(true);
    try {
      for (const item of pending) {
        await queue.enqueue(item);
        saved.add(item.id);
      }
      setNotice(`${saved.size} ${saved.size === 1 ? "scan" : "scans"} saved on this device.`);
      onQueued();
    } catch (cause) {
      setError(`Couldn't save scans on this device: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setScans((current) => current.filter((item) => !saved.has(item.id)));
      setSaving(false);
    }
  }

  async function finishRoute() {
    const id = window.sessionStorage.getItem(storageKey);
    if (!id || finalizing || loadingRef.current || pickingRef.current) return;
    setFinalizing(true);
    const pending = scans;
    const saved = new Set<string>();
    try {
      for (const item of pending) {
        await queue.enqueue(item);
        saved.add(item.id);
      }
      await queue.finalizeRouteSession(id, new Date().toISOString());
      setScans((current) => current.filter((item) => !saved.has(item.id)));
      window.sessionStorage.removeItem(storageKey);
      window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
      tripRef.current = null;
      stopRef.current = null;
      setTrip(null);
      setStop(null);
      setPickingTruck(false);
      pickingRef.current = false;
      setNotice("Route finalized. Its trace map is now available.");
      setError("");
      onQueued();
    } catch (cause) {
      setScans((current) => current.filter((item) => !saved.has(item.id)));
      setError(`Couldn't finalize this route: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setFinalizing(false);
    }
  }

  return (
    <section hidden={!active} className="flex flex-col gap-4">
      <Button variant="secondary" onClick={onBack}>Back to item linking</Button>
      <div>
        <p className="text-xs font-medium text-gray-600">Shipping / Route</p>
        <h2 className="text-2xl font-bold text-gray-900">Record a shipping route</h2>
        <Muted>Scan each truck at its location, then scan the items traveling through the route.</Muted>
      </div>
      {active && <figure className="flex flex-col items-center gap-3.5 overflow-hidden rounded-xl bg-gray-900 px-4 py-5">
        <p className="text-sm font-semibold text-white">
          {pickingTruck ? "Scan a truck item" : routeId ? "Scan a bin or add another truck location" : "Start a route to scan truck locations"}
        </p>
        <div className="h-52 w-full max-w-xs overflow-hidden rounded-lg bg-neutral-800">
          <ExpoQRScanner onScan={scan} />
        </div>
      </figure>}
      {routeId ? (
        <div className="flex flex-col gap-2">
          {trip && stop && <p className="text-sm font-medium">Current location · {stop.label}</p>}
          <Button variant="secondary" onClick={chooseTruck} disabled={pickingTruck || loadingTruck}>
            {loadingTruck ? "Loading truck…" : pickingTruck ? "Awaiting truck scan…" : "Add truck location"}
          </Button>
          <Button variant="secondary" onClick={finishRoute} disabled={finalizing || pickingTruck || loadingTruck}>
            {finalizing ? "Finalizing route…" : "Finish route"}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={chooseTruck} disabled={pickingTruck || loadingTruck}>
          {loadingTruck ? "Loading truck…" : pickingTruck ? "Awaiting truck scan…" : "Start route"}
        </Button>
      )}
      {pickingTruck && !loadingTruck && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => { lastTruckId.current = null; setError(""); }}>Retry truck scan</Button>
          <Button variant="secondary" onClick={cancelTruckSelection}>Cancel truck scan</Button>
        </div>
      )}
      {routeId && (
        <>
          <p className="text-center text-sm font-bold">{scans.length} {scans.length === 1 ? "Scan" : "Scans"}</p>
          {scans.length > 0 && (
            <Button onClick={saveScans} disabled={saving}>{saving ? "Saving…" : "Save scans"}</Button>
          )}
          <details>
            <summary className="cursor-pointer text-center text-sm font-semibold text-primary">Enter item ID manually</summary>
            <div className="mt-2 flex gap-2">
              <Label htmlFor="route-manual-item">Bin ID or trace link</Label>
              <Input id="route-manual-item" value={manualId} onChange={(event) => setManualId(event.target.value)} />
              <Button size="sm" onClick={addManual}>Add</Button>
            </div>
          </details>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {syncError && <ErrorText>{syncError}</ErrorText>}
      {notice && <p role="status" className="text-center text-sm font-medium text-green-800">{notice}</p>}
      <Muted className="text-center text-xs">{online ? "Online" : "Offline"} · {pendingCount ? `${pendingCount} scans waiting to sync` : "All route scans synced"}</Muted>
    </section>
  );
}
