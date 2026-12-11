"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Button from "@/components/ButtonMobile";
import { ErrorText, Input, Label, Muted } from "@/components/ui";
import { addressOptions, addressStopLabel, formatAddress, type AddressOption } from "@/lib/address";
import { newRouteSession, newScan, newTrip, newTripStop, type QueuedScan, type QueuedTrip, type QueuedTripStop, type ScanQueue } from "@/lib/scanQueue";
import { parseItemId } from "@/lib/qr";
import { fetchRouteItems, fetchRouteShipment, type RouteItemOption } from "@/lib/routeItems";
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
type GeocodedStop = { latitude: number; longitude: number; label: string };
type TruckAddresses = { truckId: string; options: AddressOption[] };
type RouteDraft = {
  routeSessionId: string;
  trip: QueuedTrip | null;
  stop: QueuedTripStop | null;
  scans: QueuedScan[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isQueuedTrip(value: unknown): value is QueuedTrip {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.route_session_id === "string" &&
    typeof value.company_id === "string" &&
    typeof value.truck_item_id === "string" &&
    typeof value.created_by === "string" &&
    typeof value.started_at === "string" &&
    typeof value.attempts === "number" &&
    (value.last_error === null || typeof value.last_error === "string")
  );
}

function isQueuedTripStop(value: unknown): value is QueuedTripStop {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.trip_id === "string" &&
    typeof value.stop_order === "number" &&
    typeof value.label === "string" &&
    (value.latitude === undefined || value.latitude === null || typeof value.latitude === "number") &&
    (value.longitude === undefined || value.longitude === null || typeof value.longitude === "number") &&
    typeof value.recorded_at === "string" &&
    typeof value.created_by === "string" &&
    typeof value.attempts === "number" &&
    (value.last_error === null || typeof value.last_error === "string")
  );
}

function isQueuedScan(value: unknown): value is QueuedScan {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.item_id === "string" &&
    typeof value.scanned_by === "string" &&
    typeof value.company_id === "string" &&
    typeof value.scanned_at === "string" &&
    typeof value.attempts === "number" &&
    (value.last_error === null || typeof value.last_error === "string") &&
    (value.trip_stop_id === null || typeof value.trip_stop_id === "string")
  );
}

function isRouteDraft(value: unknown): value is RouteDraft {
  if (!isRecord(value)) return false;
  return (
    typeof value.routeSessionId === "string" &&
    (value.trip === null || isQueuedTrip(value.trip)) &&
    (value.stop === null || isQueuedTripStop(value.stop)) &&
    Array.isArray(value.scans) &&
    value.scans.every(isQueuedScan)
  );
}

function isRouteItemOption(value: unknown): value is RouteItemOption {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string" ||
      typeof value.createdAt !== "string") return false;
  if (value.session === null) return true;
  return isRecord(value.session) && typeof value.session.id === "string" &&
    typeof value.session.startedAt === "string" &&
    (value.session.finalizedAt === null || typeof value.session.finalizedAt === "string") &&
    typeof value.session.createdBy === "string";
}

async function geocodeStop(client: SupabaseClient, truckItemId: string, addressKey: string): Promise<GeocodedStop> {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!sessionData.session) throw new Error("Sign in again to record stop coordinates.");

  const response = await fetch("/api/trace/coordinates", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ truckItemId, addressKey }),
  });
  if (!response.ok) throw new Error(`Stop geocoding failed with HTTP ${response.status}.`);

  const result: unknown = await response.json();
  if (
    !isRecord(result) ||
    typeof result.latitude !== "number" ||
    !Number.isFinite(result.latitude) ||
    typeof result.longitude !== "number" ||
    !Number.isFinite(result.longitude) ||
    typeof result.label !== "string" ||
    !result.label.trim()
  ) {
    throw new Error("Stop geocoding returned invalid coordinates.");
  }
  return { latitude: result.latitude, longitude: result.longitude, label: result.label };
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
  const draftStorageKey = `${storageKey}:draft`;
  const selectedItemStorageKey = `${storageKey}:item`;
  const selectedItemCacheKey = `${selectedItemStorageKey}:data`;
  const getSnapshot = useCallback(() => window.sessionStorage.getItem(storageKey), [storageKey]);
  const routeId = useSyncExternalStore(subscribe, getSnapshot, serverSnapshot);
  const [routeItems, setRouteItems] = useState<RouteItemOption[]>([]);
  const [selectedRouteItem, setSelectedRouteItem] = useState<RouteItemOption | null>(null);
  const [loadingRouteItems, setLoadingRouteItems] = useState(true);
  const [routeItemsError, setRouteItemsError] = useState("");
  const [sharedRouteLoadingId, setSharedRouteLoadingId] = useState<string | null>(null);
  const sharedRouteLoading = selectedRouteItem?.session?.id === sharedRouteLoadingId;
  const [trip, setTrip] = useState<QueuedTrip | null>(null);
  const [stop, setStop] = useState<QueuedTripStop | null>(null);
  const [scans, setScans] = useState<QueuedScan[]>([]);
  const [restoredRouteId, setRestoredRouteId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [manualId, setManualId] = useState("");
  const [pickingTruck, setPickingTruck] = useState(false);
  const [loadingTruck, setLoadingTruck] = useState(false);
  const [truckAddresses, setTruckAddresses] = useState<TruckAddresses | null>(null);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const loadingRef = useRef(false);
  const pickingRef = useRef(false);
  const choosingAddress = useRef(false);
  const lastTruckId = useRef<string | null>(null);
  const tripRef = useRef<QueuedTrip | null>(null);
  const stopRef = useRef<QueuedTripStop | null>(null);

  const refreshRouteItems = useCallback(async () => {
    setLoadingRouteItems(true);
    try {
      const items = await fetchRouteItems(client);
      const localSessions = await queue.listRouteSessions();
      const hydratedItems = items.map((item) => {
        if (item.session) return item;
        const localSession = localSessions.find((session) => session.route_item_id === item.id);
        return localSession ? {
          ...item,
          session: {
            id: localSession.id,
            startedAt: localSession.started_at,
            finalizedAt: localSession.finalized_at,
            createdBy: localSession.created_by,
          },
        } : item;
      });
      setRouteItems(hydratedItems);
      setRouteItemsError("");
      const storedItemId = window.sessionStorage.getItem(selectedItemStorageKey);
      let storedItem = hydratedItems.find((item) => item.id === storedItemId) ?? null;
      if (storedItem?.session?.finalizedAt) storedItem = null;
      setSelectedRouteItem(storedItem);
      if (storedItem) {
        window.sessionStorage.setItem(selectedItemCacheKey, JSON.stringify(storedItem));
        if (storedItem.session) window.sessionStorage.setItem(storageKey, storedItem.session.id);
        else window.sessionStorage.removeItem(storageKey);
      } else {
        window.sessionStorage.removeItem(selectedItemStorageKey);
        window.sessionStorage.removeItem(storageKey);
        window.sessionStorage.removeItem(selectedItemCacheKey);
      }
      window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
    } catch (cause) {
      const selectedItemId = window.sessionStorage.getItem(selectedItemStorageKey);
      const cachedValue = window.sessionStorage.getItem(selectedItemCacheKey);
      let cachedItem: RouteItemOption | null = null;
      try {
        const parsed: unknown = cachedValue ? JSON.parse(cachedValue) : null;
        if (isRouteItemOption(parsed) && parsed.id === selectedItemId && !parsed.session?.finalizedAt) cachedItem = parsed;
      } catch {
        cachedItem = null;
      }
      if (cachedItem) {
        setRouteItems([cachedItem]);
        setSelectedRouteItem(cachedItem);
        setRouteItemsError("Couldn't refresh Route items. Continuing with the previously selected shipment while offline.");
      } else {
        setRouteItemsError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setLoadingRouteItems(false);
    }
  }, [client, queue, selectedItemCacheKey, selectedItemStorageKey, storageKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshRouteItems(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshRouteItems]);

  function chooseRouteItem(routeItemId: string) {
    const routeItem = routeItems.find((item) => item.id === routeItemId) ?? null;
    setSelectedRouteItem(routeItem);
    setSharedRouteLoadingId(null);
    setError("");
    setNotice("");
    setTrip(null);
    setStop(null);
    tripRef.current = null;
    stopRef.current = null;
    setScans([]);
    setRestoredRouteId(null);
    if (routeItem) {
      window.sessionStorage.setItem(selectedItemStorageKey, routeItem.id);
      window.sessionStorage.setItem(selectedItemCacheKey, JSON.stringify(routeItem));
      if (routeItem.session && !routeItem.session.finalizedAt) {
        window.sessionStorage.setItem(storageKey, routeItem.session.id);
      } else {
        window.sessionStorage.removeItem(storageKey);
      }
    } else {
      window.sessionStorage.removeItem(selectedItemStorageKey);
      window.sessionStorage.removeItem(selectedItemCacheKey);
      window.sessionStorage.removeItem(storageKey);
    }
    window.sessionStorage.removeItem(draftStorageKey);
    window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
  }

  const persistRouteDraft = useCallback((
    routeSessionId: string,
    currentTrip: QueuedTrip | null,
    currentStop: QueuedTripStop | null,
    pendingScans: QueuedScan[]
  ) => {
    try {
      window.sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          routeSessionId,
          trip: currentTrip,
          stop: currentStop,
          scans: pendingScans,
        } satisfies RouteDraft)
      );
    } catch (cause) {
      setError(`Couldn't save the active route draft: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }, [draftStorageKey]);

  useEffect(() => {
    let cancelled = false;
    tripRef.current = null;
    stopRef.current = null;
    if (routeId === null) return () => { cancelled = true; };
    const currentRouteId = routeId;

    async function restoreRouteDraft() {
      let draft: RouteDraft | null = null;
      let restoreError = "";
      try {
        const raw = window.sessionStorage.getItem(draftStorageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (!isRouteDraft(parsed)) throw new Error("The saved route draft is invalid.");
          if (parsed.routeSessionId === currentRouteId) draft = parsed;
        }
      } catch (cause) {
        restoreError = `Couldn't restore the saved route draft: ${
          cause instanceof Error ? cause.message : String(cause)
        }`;
      }

      try {
        const [queuedTrips, queuedStops] = await Promise.all([queue.listTrips(), queue.listStops()]);
        if (cancelled) return;
        const routeTrips = queuedTrips
          .filter((entry) => entry.route_session_id === currentRouteId)
          .sort((a, b) => a.started_at.localeCompare(b.started_at));
        const restoredTrip =
          draft?.trip?.route_session_id === currentRouteId
            ? draft.trip
            : routeTrips[routeTrips.length - 1] ?? null;
        const routeStops = restoredTrip
          ? queuedStops
              .filter((entry) => entry.trip_id === restoredTrip.id)
              .sort((a, b) => a.stop_order - b.stop_order)
          : [];
        const restoredStop =
          draft?.stop?.trip_id === restoredTrip?.id
            ? draft.stop
            : routeStops[routeStops.length - 1] ?? null;

        if (!restoredTrip && selectedRouteItem?.session?.id === currentRouteId) {
          setScans(draft?.scans ?? []);
          setError(restoreError);
          return;
        }

        tripRef.current = restoredTrip;
        stopRef.current = restoredStop;
        setTrip(restoredTrip);
        setStop(restoredStop);
        setScans(draft?.scans ?? []);
        setError(restoreError);
        persistRouteDraft(currentRouteId, restoredTrip, restoredStop, draft?.scans ?? []);
      } catch (cause) {
        if (!cancelled) {
          setError(`Couldn't restore the active route: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
      } finally {
        if (!cancelled) setRestoredRouteId(currentRouteId);
      }
    }

    void restoreRouteDraft();
    return () => { cancelled = true; };
  }, [draftStorageKey, persistRouteDraft, queue, routeId, selectedRouteItem]);

  useEffect(() => {
    const session = selectedRouteItem?.session;
    if (!selectedRouteItem || !session || session.finalizedAt) {
      return;
    }
    let cancelled = false;
    queue.enqueueRouteSession({
      id: session.id,
      company_id: companyId,
      route_item_id: selectedRouteItem.id,
      created_by: session.createdBy,
      queued_by: userId,
      started_at: session.startedAt,
      finalized_at: null,
      attempts: 0,
      last_error: null,
    }).then(() => {
      if (!cancelled) setSharedRouteLoadingId(session.id);
      return fetchRouteShipment(client, selectedRouteItem.id);
    }).then((shipment) => {
      if (cancelled || shipment.session?.id !== session.id) return;
      const latestStop = shipment.stops.at(-1);
      if (!latestStop) return;
      const restoredTrip: QueuedTrip = {
        id: latestStop.tripId,
        route_session_id: session.id,
        company_id: companyId,
        truck_item_id: latestStop.truckItemId,
        created_by: session.createdBy,
        started_at: latestStop.recordedAt,
        attempts: 0,
        last_error: null,
      };
      const restoredStop: QueuedTripStop = {
        id: latestStop.id,
        trip_id: latestStop.tripId,
        stop_order: latestStop.stopOrder,
        label: latestStop.label,
        latitude: latestStop.latitude,
        longitude: latestStop.longitude,
        recorded_at: latestStop.recordedAt,
        created_by: session.createdBy,
        attempts: 0,
        last_error: null,
      };
      tripRef.current = restoredTrip;
      stopRef.current = restoredStop;
      setTrip(restoredTrip);
      setStop(restoredStop);
    }).catch((cause) => {
      if (!cancelled) {
        setError(`Couldn't restore the shared route: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }).finally(() => {
      if (!cancelled) setSharedRouteLoadingId(null);
    });
    return () => { cancelled = true; };
  }, [client, companyId, queue, selectedRouteItem, userId]);

  function chooseTruck() {
    if (loadingRef.current || pickingRef.current) return;
    lastTruckId.current = null;
    pickingRef.current = true;
    setPickingTruck(true);
    setError("");
  }

  function cancelTruckSelection() {
    pickingRef.current = false;
    choosingAddress.current = false;
    setPickingTruck(false);
    setTruckAddresses(null);
  }

  const addTruck = useCallback(async (id: string, addressKey?: string) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoadingTruck(true);
    try {
      if (!selectedRouteItem) throw new Error("Choose a Route item before scanning a truck.");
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

      const { data: fields, error: fieldsError } = await client.from("field_definitions")
        .select("key, label").eq("item_type_id", truck.item_type_id).eq("field_type", "address")
        .order("sort_order");
      if (fieldsError) throw new Error(fieldsError.message);
      const options = addressOptions(truck.data, fields ?? []);
      if (!addressKey && options.length > 1) {
        choosingAddress.current = true;
        setTruckAddresses({ truckId: id, options });
        return;
      }
      const selected = addressKey ? options.find(({ key }) => key === addressKey) : options[0];
      if (!selected) throw new Error("Fill in an Address field on this Truck before recording a stop.");

      const recordedAt = new Date();
      let coordinates: GeocodedStop | null = null;
      try {
        coordinates = await geocodeStop(client, id, selected.key);
      } catch (cause) {
        console.error("Could not save truck stop coordinates at scan time.", cause);
      }
      const locationName = coordinates?.label ?? addressStopLabel(selected);

      let routeSessionId = window.sessionStorage.getItem(storageKey);
      let createdRoute = false;
      if (!routeSessionId) {
        const route = newRouteSession({ userId, companyId, routeItemId: selectedRouteItem.id });
        await queue.enqueueRouteSession(route);
        routeSessionId = route.id;
        createdRoute = true;
      }
      const nextTrip = newTrip({ truckItemId: id, userId, companyId, routeSessionId });
      await queue.enqueueTrip(nextTrip);
      const nextStop = newTripStop({
        tripId: nextTrip.id,
        order: 1,
        label: locationName,
        latitude: coordinates?.latitude ?? null,
        longitude: coordinates?.longitude ?? null,
        userId,
        now: recordedAt,
      });
      await queue.enqueueStop(nextStop);
      tripRef.current = nextTrip;
      stopRef.current = nextStop;
      setTrip(nextTrip);
      setStop(nextStop);
      setError("");
      if (createdRoute) {
        window.sessionStorage.setItem(storageKey, routeSessionId);
        window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
      }
      persistRouteDraft(routeSessionId, nextTrip, nextStop, scans);
      pickingRef.current = false;
      choosingAddress.current = false;
      setPickingTruck(false);
      setTruckAddresses(null);
      setNotice(
        coordinates
          ? `${locationName} added to this route.`
          : `${locationName} added; its name and time are saved, but its coordinates are unavailable.`
      );
      onQueued();
    } catch (cause) {
      setError(`Couldn't add this truck location: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      loadingRef.current = false;
      setLoadingTruck(false);
    }
  }, [client, companyId, onQueued, persistRouteDraft, queue, scans, selectedRouteItem, storageKey, userId]);

  const scan = useCallback((value: string) => {
    const id = parseItemId(value);
    if (!id) {
      setError("That isn't an item QR code or UUID.");
      return false;
    }
    if (loadingRef.current || choosingAddress.current) return false;
    if (sharedRouteLoading) return false;
    if (!selectedRouteItem && !pickingRef.current) {
      setError("Choose a Route item before scanning shipment items.");
      return false;
    }
    if (routeId && restoredRouteId !== routeId) return false;
    if (pickingRef.current) {
      if (lastTruckId.current === id) return false;
      lastTruckId.current = id;
      setError("");
      void addTruck(id);
      return true;
    }
    if (id === tripRef.current?.truck_item_id) return false;
    if (selectedRouteItem && !stopRef.current) {
      setError("Scan a truck location before scanning bins in this route.");
      return false;
    }
    const next = newScan({
      itemId: id,
      userId,
      companyId,
      tripStopId: stopRef.current?.id ?? null,
    });
    setError("");
    setNotice("");
    const alreadyScanned = scans.some((item) => item.item_id === id && item.trip_stop_id === next.trip_stop_id);
    if (!alreadyScanned) {
      const pendingScans = [...scans, next];
      setScans(pendingScans);
      if (routeId && tripRef.current && stopRef.current) {
        persistRouteDraft(routeId, tripRef.current, stopRef.current, pendingScans);
      }
    }
    return true;
  }, [addTruck, companyId, persistRouteDraft, restoredRouteId, routeId, scans, selectedRouteItem, sharedRouteLoading, userId]);

  function addManual() {
    if (scan(manualId)) setManualId("");
  }

  async function saveDraft() {
    if (!routeId || saving) return;
    const pending = scans;
    const saved = new Set<string>();
    setSaving(true);
    try {
      for (const item of pending) {
        await queue.enqueue(item);
        saved.add(item.id);
      }
      setNotice(pending.length
        ? `${saved.size} ${saved.size === 1 ? "scan" : "scans"} saved on this device; they will sync when online.`
        : "Route draft saved on this device; it will be shared with coworkers after sync.");
      onQueued();
    } catch (cause) {
      setError(`Couldn't save scans on this device: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      const remaining = scans.filter((item) => !saved.has(item.id));
      setScans(remaining);
      if (routeId && restoredRouteId === routeId) {
        persistRouteDraft(routeId, trip, stop, remaining);
      }
      setSaving(false);
    }
  }

  async function finishRoute() {
    const id = window.sessionStorage.getItem(storageKey);
    if (!id || id !== routeId || restoredRouteId !== routeId || finalizing || loadingRef.current || pickingRef.current) return;
    setFinalizing(true);
    const pending = scans;
    const saved = new Set<string>();
    try {
      for (const item of pending) {
        await queue.enqueue(item);
        saved.add(item.id);
      }
      const finalizedAt = new Date().toISOString();
      await queue.finalizeRouteSession(id, finalizedAt);
      setRestoredRouteId(null);
      setScans((current) => current.filter((item) => !saved.has(item.id)));
      window.sessionStorage.removeItem(draftStorageKey);
      window.sessionStorage.removeItem(storageKey);
      window.sessionStorage.removeItem(selectedItemStorageKey);
      window.sessionStorage.removeItem(selectedItemCacheKey);
      window.dispatchEvent(new Event(ROUTE_SESSION_EVENT));
      setRouteItems((items) => items.map((item) => item.id === selectedRouteItem?.id && item.session
        ? { ...item, session: { ...item.session, finalizedAt } } : item));
      setSelectedRouteItem(null);
      tripRef.current = null;
      stopRef.current = null;
      setTrip(null);
      setStop(null);
      setPickingTruck(false);
      pickingRef.current = false;
      setNotice("Shipment finalized. Its map and scan history are available in the Route item details.");
      setError("");
      onQueued();
    } catch (cause) {
      setScans((current) => current.filter((item) => !saved.has(item.id)));
      setError(`Couldn't finalize this route: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setFinalizing(false);
    }
  }

  const restoringRoute = Boolean(routeId && restoredRouteId !== routeId);

  return (
    <section hidden={!active} className="flex flex-col gap-4">
      <Button variant="secondary" onClick={onBack}>Back to item linking</Button>
      <div>
        <p className="text-xs font-medium text-gray-600">Shipping / Route</p>
        <h2 className="text-2xl font-bold text-gray-900">Record a shipment</h2>
        <Muted>Choose its Route item, scan each truck at its location, then scan the items traveling through the shipment.</Muted>
      </div>
      {selectedRouteItem ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white p-3">
          <div>
            <p className="font-semibold">{selectedRouteItem.name}</p>
            <Muted>{routeId ? "Draft · shared after sync" : "Ready to start"}</Muted>
          </div>
          <Button variant="secondary" disabled={Boolean(routeId) || pickingTruck || loadingTruck || finalizing}
            onClick={() => chooseRouteItem("")}>Change Route item</Button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
          <Label htmlFor="route-shipment">Route item</Label>
          <select id="route-shipment" value="" disabled={loadingRouteItems || Boolean(routeItemsError)}
            onChange={(event) => chooseRouteItem(event.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
            <option value="">{loadingRouteItems ? "Loading Route items…" : "Choose a shipment…"}</option>
            {routeItems.filter((item) => !item.session?.finalizedAt).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}{item.session ? " · Draft" : " · Not started"}
              </option>
            ))}
          </select>
          {!loadingRouteItems && !routeItemsError && !routeItems.some((item) => !item.session?.finalizedAt) && (
            <Muted>No available shipments. Create a Route item first, then return here.</Muted>
          )}
          {routeItemsError && <ErrorText>{routeItemsError}</ErrorText>}
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/items/new" className="text-sm font-semibold text-primary underline">
              Create a Route item
            </Link>
            <Button size="sm" variant="secondary" disabled={loadingRouteItems}
              onClick={() => void refreshRouteItems()}>
              {loadingRouteItems ? "Refreshing…" : "Refresh Route items"}
            </Button>
          </div>
        </div>
      )}
      {active && selectedRouteItem && !truckAddresses && <figure className="flex flex-col items-center gap-3.5 overflow-hidden rounded-xl bg-gray-900 px-4 py-5">
        <p className="text-sm font-semibold text-white">
          {pickingTruck ? "Scan a truck item" : routeId ? "Scan an item or add another truck location" : "Start the shipment by scanning a truck"}
        </p>
        <div className="h-52 w-full max-w-xs overflow-hidden rounded-lg bg-neutral-800">
          <ExpoQRScanner onScan={scan} />
        </div>
      </figure>}
      {truckAddresses && (
        <fieldset disabled={loadingTruck} className="grid gap-2 rounded-lg border border-gray-200 bg-white p-3">
          <legend className="px-1 font-semibold">Choose a stop address</legend>
          {truckAddresses.options.map((option) => (
            <Button key={option.key} variant="secondary" onClick={() => {
              setError("");
              void addTruck(truckAddresses.truckId, option.key);
            }}>
              <span className="block">{option.label}</span>
              <span className="block text-sm font-normal">{formatAddress(option.address)}</span>
            </Button>
          ))}
          <Button variant="secondary" onClick={cancelTruckSelection}>Cancel address selection</Button>
        </fieldset>
      )}
      {routeId && selectedRouteItem ? (
        <div className="flex flex-col gap-2">
          {trip && stop && <p className="text-sm font-medium">Current location · {stop.label}</p>}
          <Button variant="secondary" onClick={chooseTruck}
            disabled={restoringRoute || sharedRouteLoading || pickingTruck || loadingTruck}>
            {restoringRoute || sharedRouteLoading ? "Restoring route…" : loadingTruck ? "Loading truck…" : pickingTruck ? "Awaiting truck scan…" : "Add truck location"}
          </Button>
          <Button variant="secondary" onClick={finishRoute}
            disabled={restoringRoute || sharedRouteLoading || finalizing || pickingTruck || loadingTruck}>
            {finalizing ? "Finalizing…" : "Finalize shipment"}
          </Button>
        </div>
      ) : selectedRouteItem ? (
        <Button variant="secondary" onClick={chooseTruck}
          disabled={loadingRouteItems || sharedRouteLoading || pickingTruck || loadingTruck}>
          {loadingTruck ? "Loading truck…" : pickingTruck ? "Awaiting truck scan…" : "Start shipment"}
        </Button>
      ) : null}
      {pickingTruck && !loadingTruck && !truckAddresses && (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => { lastTruckId.current = null; setError(""); }}>Retry truck scan</Button>
          <Button variant="secondary" onClick={cancelTruckSelection}>Cancel truck scan</Button>
        </div>
      )}
      {routeId && selectedRouteItem && (
        <>
          <p className="text-center text-sm font-bold">{scans.length} {scans.length === 1 ? "Scan" : "Scans"}</p>
          <Button onClick={saveDraft} disabled={saving || restoringRoute || sharedRouteLoading}>
            {saving ? "Saving…" : "Save route draft"}
          </Button>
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
      <Muted className="text-center text-xs">{online ? "Online" : "Offline"} · {pendingCount ? `${pendingCount} scans waiting to sync` : "No scans waiting to sync"}</Muted>
    </section>
  );
}
