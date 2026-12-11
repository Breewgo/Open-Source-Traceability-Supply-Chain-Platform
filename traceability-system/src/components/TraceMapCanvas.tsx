"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import { divIcon, Map as LeafletMap, type LatLngTuple } from "leaflet";
import {
  LeafletContext,
  createLeafletContext,
  type LeafletContextInterface,
} from "@react-leaflet/core";
import { formatTraceTime } from "@/lib/trace";
import type { TraceMapStop } from "@/lib/traceMap";

type OsrmResponse = {
  code: "Ok";
  waypoints: unknown[];
  routes: {
    geometry: {
      coordinates: [number, number][];
    };
  }[];
};

const DEFAULT_CENTER: LatLngTuple = [20, 0];
const OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving";
const MAX_ROUTE_COORDINATES = 25;
const UNASSIGNED_TRIP = "unassigned";

type RouteInput = { routeId: string; coordinates: string[]; stopIds: string[] };
type LocatedTraceMapStop = TraceMapStop & { latitude: number; longitude: number };

function hasCoordinates(stop: TraceMapStop): stop is LocatedTraceMapStop {
  return (
    typeof stop.latitude === "number" &&
    typeof stop.longitude === "number" &&
    Number.isFinite(stop.latitude) &&
    Number.isFinite(stop.longitude) &&
    stop.latitude >= -90 &&
    stop.latitude <= 90 &&
    stop.longitude >= -180 &&
    stop.longitude <= 180
  );
}

function routeInputsFor(stops: LocatedTraceMapStop[]): RouteInput[] {
  if (stops.length < 2) return [];
  return [{
    routeId: "truck-address-history",
    coordinates: stops.map((stop) => `${stop.longitude},${stop.latitude}`),
    stopIds: stops.map((stop) => `${stop.tripId ?? UNASSIGNED_TRIP}:${stop.id}`),
  }];
}

function isOsrmResponse(value: unknown): value is OsrmResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as { code?: unknown; routes?: unknown; waypoints?: unknown };
  if (
    response.code !== "Ok" ||
    !Array.isArray(response.routes) ||
    !Array.isArray(response.waypoints)
  ) return false;

  const firstRoute = response.routes[0];
  if (!firstRoute || typeof firstRoute !== "object") return false;
  const geometry = (firstRoute as { geometry?: unknown }).geometry;
  if (!geometry || typeof geometry !== "object") return false;
  const coordinates = (geometry as { coordinates?: unknown }).coordinates;

  return (
    Array.isArray(coordinates) &&
    coordinates.length > 0 &&
    coordinates.every(
      (coordinate) =>
        Array.isArray(coordinate) &&
        coordinate.length >= 2 &&
        typeof coordinate[0] === "number" &&
        Number.isFinite(coordinate[0]) &&
        typeof coordinate[1] === "number" &&
        Number.isFinite(coordinate[1])
    )
  );
}

function recordedTime(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatTraceTime(date.toISOString());
}

function markerOffsets(stops: LocatedTraceMapStop[]): [number, number][] {
  const groups = new Map<string, number[]>();
  stops.forEach((stop, index) => {
    const key = `${stop.latitude.toFixed(4)},${stop.longitude.toFixed(4)}`;
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });

  const offsets = stops.map((): [number, number] => [0, 0]);
  for (const indexes of groups.values()) {
    if (indexes.length < 2) continue;
    const radius = Math.max(20, indexes.length * 5);
    indexes.forEach((stopIndex, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / indexes.length;
      offsets[stopIndex] = [
        Math.round(Math.cos(angle) * radius),
        Math.round(Math.sin(angle) * radius),
      ];
    });
  }
  return offsets;
}

function numberedStopIcon(number: number, offset: [number, number], isFirst: boolean) {
  const size = 28;
  const color = isFirst ? "#15803d" : "#166534";
  return divIcon({
    className: "trace-map-stop-marker",
    html: `<span role="img" aria-label="Stop ${number}" style="display:flex;width:${size}px;height:${size}px;align-items:center;justify-content:center;border:2px solid white;border-radius:50%;background:${color};box-shadow:0 1px 5px #0008;color:white;font-weight:700">${number}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2 - offset[0], size / 2 - offset[1]],
  });
}

function routeChunks(coordinates: string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < coordinates.length - 1; start += MAX_ROUTE_COORDINATES - 1) {
    chunks.push(coordinates.slice(start, start + MAX_ROUTE_COORDINATES));
  }
  return chunks;
}

async function fetchRouteChunk(
  coordinates: string[],
  signal: AbortSignal
): Promise<LatLngTuple[]> {
  const response = await fetch(`${OSRM_ROUTE_URL}/${coordinates.join(";")}?overview=full&geometries=geojson&steps=false`, {
    signal,
  });
  if (!response.ok) throw new Error(`OSRM returned HTTP ${response.status}.`);
  const payload: unknown = await response.json();
  if (!isOsrmResponse(payload)) throw new Error("OSRM returned invalid route geometry.");
  if (payload.waypoints.length !== coordinates.length) {
    throw new Error("OSRM did not resolve every recorded location.");
  }
  return payload.routes[0].geometry.coordinates.map(
    ([longitude, latitude]) => [latitude, longitude] as LatLngTuple
  );
}

function FitStops({ stops }: { stops: LocatedTraceMapStop[] }) {
  const map = useMap();

  useEffect(() => {
    if (stops.length === 1) {
      map.setView([stops[0].latitude, stops[0].longitude], 9);
    } else if (stops.length > 1) {
      map.fitBounds(
        stops.map((stop) => [stop.latitude, stop.longitude] as LatLngTuple),
        { padding: [28, 28], maxZoom: 12 }
      );
    }
  }, [map, stops]);

  return null;
}

function TraceMapContainer({
  center,
  children,
}: {
  center: LatLngTuple;
  children: ReactNode;
}) {
  const [context, setContext] = useState<LeafletContextInterface | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const removalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialView = useRef(center);

  const setContainer = useCallback((container: HTMLDivElement | null) => {
    if (!container) {
      const map = mapRef.current;
      if (!map) return;

      if (removalTimer.current) clearTimeout(removalTimer.current);
      // Keep the map alive if React immediately reconnects this ref.
      removalTimer.current = setTimeout(() => {
        removalTimer.current = null;
        if (!map.getContainer().isConnected) {
          map.remove();
          if (mapRef.current === map) mapRef.current = null;
        }
      }, 0);
      return;
    }

    if (removalTimer.current) {
      clearTimeout(removalTimer.current);
      removalTimer.current = null;
    }

    if (mapRef.current?.getContainer() === container) return;

    mapRef.current?.remove();
    const map = new LeafletMap(container, { scrollWheelZoom: false });
    map.setView(initialView.current, 2);
    mapRef.current = map;
    setContext(createLeafletContext(map));
  }, []);

  return (
    <div
      ref={setContainer}
      aria-label="Traceability route map"
      className="h-80 w-full rounded-2xl border border-zinc-200"
    >
      {context && (
        <LeafletContext.Provider value={context}>{children}</LeafletContext.Provider>
      )}
    </div>
  );
}

export default function TraceMapCanvas({ stops }: { stops: TraceMapStop[] }) {
  const mappedStops = useMemo(() => stops.filter(hasCoordinates), [stops]);
  const [routeResult, setRouteResult] = useState<{
    key: string;
    routes: { routeId: string; positions: LatLngTuple[] }[];
    status: "ready" | "error";
  } | null>(null);
  const routeInputs = useMemo(() => routeInputsFor(mappedStops), [mappedStops]);
  const routeKey = JSON.stringify(routeInputs);
  const routeStatus =
    routeInputs.length === 0
      ? "idle"
      : routeResult?.key === routeKey
        ? routeResult.status
        : "loading";
  const routes = routeResult?.key === routeKey ? routeResult.routes : [];

  useEffect(() => {
    if (routeInputs.length === 0) return;

    const controller = new AbortController();

    async function fetchRoute() {
      const routes: { routeId: string; positions: LatLngTuple[] }[] = [];
      for (const input of routeInputs) {
        const positions: LatLngTuple[] = [];
        for (const chunk of routeChunks(input.coordinates)) {
          const segment = await fetchRouteChunk(chunk, controller.signal);
          const last = positions.at(-1);
          const first = segment[0];
          const start = last && first && last[0] === first[0] && last[1] === first[1] ? 1 : 0;
          positions.push(...segment.slice(start));
        }
        routes.push({ routeId: input.routeId, positions });
      }
      setRouteResult({
        key: routeKey,
        routes,
        status: "ready",
      });
    }

    void fetchRoute().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error("Unable to load trace route from OSRM.", error);
      setRouteResult({ key: routeKey, routes: [], status: "error" });
    });

    return () => controller.abort();
  }, [routeInputs, routeKey]);

  const center: LatLngTuple = mappedStops.length
    ? [mappedStops[0].latitude, mappedStops[0].longitude]
    : DEFAULT_CENTER;
  const offsets = markerOffsets(mappedStops);

  return (
    <div>
      {routeStatus === "loading" && (
        <p className="mb-2 text-sm text-zinc-600" role="status">
          Loading driving route…
        </p>
      )}
      {routeStatus === "error" && (
        <p className="mb-2 text-sm text-amber-800" role="alert">
          The driving route could not be loaded. Recorded locations are still shown.
        </p>
      )}
      <TraceMapContainer center={center}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Routing by <a href="https://project-osrm.org/">OSRM</a>'
          referrerPolicy="strict-origin-when-cross-origin"
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitStops stops={mappedStops} />
        {routes.map(({ routeId, positions }) =>
          positions.length > 1 ? (
            <Polyline key={routeId} positions={positions} pathOptions={{ color: "#166534", weight: 5 }} />
          ) : null
        )}
        {mappedStops.map((stop, index) => {
          const time = recordedTime(stop.recordedAt);
          return (
            <Marker
              key={stop.id}
              position={[stop.latitude, stop.longitude]}
              icon={numberedStopIcon(index + 1, offsets[index], index === 0)}
              title={`Stop ${index + 1}: ${stop.label}`}
            >
              <Popup>
                <strong>{stop.label}</strong>
                {time && <p>{time}</p>}
              </Popup>
            </Marker>
          );
        })}
      </TraceMapContainer>
    </div>
  );
}
