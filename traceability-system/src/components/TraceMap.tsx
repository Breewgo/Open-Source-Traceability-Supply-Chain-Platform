"use client";

import dynamic from "next/dynamic";
import type { TraceMapStop } from "@/lib/traceMap";

const TraceMapCanvas = dynamic(() => import("./TraceMapCanvas"), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-80 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-200 text-sm text-zinc-600"
      role="status"
    >
      Loading map…
    </div>
  ),
});

function isValidLocation(
  stop: TraceMapStop
): stop is TraceMapStop & { latitude: number; longitude: number } {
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

export default function TraceMap({
  stops,
  error,
}: {
  stops: TraceMapStop[];
  error?: string;
}) {
  const validStops = stops.filter(isValidLocation);
  const invalidLocationCount = stops.length - validStops.length;
  const hasRoute = validStops.length > 1;

  return (
    <div>
      <div aria-live="polite" className="mb-3 min-h-6 text-sm text-zinc-600">
        {error ? (
          <p role="alert">{error}</p>
        ) : validStops.length === 0 ? (
          stops.length === 0
            ? <p>No finalized shipping route is available for this item yet.</p>
            : <p>Recorded stops are listed below, but no coordinates are available to map them.</p>
        ) : !hasRoute ? (
          <p>A driving route will appear when at least two recorded stops have coordinates.</p>
        ) : (
          <p>Follow this finalized route from stop to stop.</p>
        )}
        {invalidLocationCount > 0 && (
          <p role="status" className="mt-1 text-amber-800">
            {invalidLocationCount} recorded stop{invalidLocationCount === 1 ? "" : "s"} do not
            have valid coordinates and cannot be plotted.
          </p>
        )}
      </div>
      <TraceMapCanvas stops={validStops} />
    </div>
  );
}
