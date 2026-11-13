"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  CircleMarker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import { Map as LeafletMap, type LatLngTuple } from "leaflet";
import {
  LeafletContext,
  createLeafletContext,
  type LeafletContextInterface,
} from "@react-leaflet/core";
import { formatTraceTime } from "@/lib/trace";
import type { TraceMapStop } from "@/lib/traceMap";

type OsrmResponse = {
  code: "Ok";
  routes: {
    geometry: {
      coordinates: [number, number][];
    };
  }[];
};

const DEFAULT_CENTER: LatLngTuple = [20, 0];
const OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving";

function isOsrmResponse(value: unknown): value is OsrmResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as { code?: unknown; routes?: unknown };
  if (response.code !== "Ok" || !Array.isArray(response.routes)) return false;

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

function FitStops({ stops }: { stops: TraceMapStop[] }) {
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
  const [routeResult, setRouteResult] = useState<{
    key: string;
    route: LatLngTuple[];
    status: "ready" | "error";
  } | null>(null);
  const routeKey = stops.map((stop) => `${stop.longitude},${stop.latitude}`).join(";");
  const routeStatus =
    stops.length < 2
      ? "idle"
      : routeResult?.key === routeKey
        ? routeResult.status
        : "loading";
  const route = routeResult?.key === routeKey ? routeResult.route : [];

  useEffect(() => {
    if (stops.length < 2) return;

    const controller = new AbortController();
    const url = `${OSRM_ROUTE_URL}/${routeKey}?overview=full&geometries=geojson&steps=false`;

    async function fetchRoute() {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`OSRM returned HTTP ${response.status}.`);
      const payload: unknown = await response.json();
      if (!isOsrmResponse(payload)) throw new Error("OSRM returned invalid route geometry.");
      setRouteResult({
        key: routeKey,
        route: payload.routes[0].geometry.coordinates.map(
          ([longitude, latitude]) => [latitude, longitude] as LatLngTuple
        ),
        status: "ready",
      });
    }

    void fetchRoute().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error("Unable to load trace route from OSRM.", error);
      setRouteResult({ key: routeKey, route: [], status: "error" });
    });

    return () => controller.abort();
  }, [routeKey, stops.length]);

  const center: LatLngTuple = stops.length
    ? [stops[0].latitude, stops[0].longitude]
    : DEFAULT_CENTER;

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
        <FitStops stops={stops} />
        {route.length > 1 && <Polyline positions={route} pathOptions={{ color: "#166534", weight: 5 }} />}
        {stops.map((stop, index) => {
          const time = recordedTime(stop.recordedAt);
          return (
            <CircleMarker
              key={stop.id}
              center={[stop.latitude, stop.longitude]}
              radius={8}
              pathOptions={{
                color: "#ffffff",
                fillColor: index === 0 ? "#15803d" : "#166534",
                fillOpacity: 1,
                weight: 2,
              }}
            >
              <Tooltip permanent direction="top">
                {index + 1}
              </Tooltip>
              <Popup>
                <strong>{stop.label}</strong>
                {time && <p>{time}</p>}
              </Popup>
            </CircleMarker>
          );
        })}
      </TraceMapContainer>
    </div>
  );
}
