"use client";

import dynamic from "next/dynamic";
import type { TraceMapStop } from "@/lib/traceMap";

const TraceMapCanvas = dynamic(() => import("./TraceMapCanvas"), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-80 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-200 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
      role="status"
    >
      Loading map…
    </div>
  ),
});

export default function TraceMap({
  stops,
  error,
}: {
  stops: TraceMapStop[];
  error?: string;
}) {
  const validStops = stops.filter(
    (stop) =>
      Number.isFinite(stop.latitude) &&
      Number.isFinite(stop.longitude) &&
      stop.latitude >= -90 &&
      stop.latitude <= 90 &&
      stop.longitude >= -180 &&
      stop.longitude <= 180
  );
  const invalidLocationCount = stops.length - validStops.length;

  return (
    <div>
      <div aria-live="polite" className="mb-3 min-h-6 text-sm text-zinc-600 dark:text-zinc-300">
        {error ? (
          <p role="alert">{error}</p>
        ) : validStops.length === 0 ? (
          <p>
            Location data is not connected yet. Recorded locations will appear here when the
            trace-map Supabase query is ready.
          </p>
        ) : validStops.length === 1 ? (
          <p>A driving route will appear when at least two locations are recorded.</p>
        ) : (
          <p>Showing recorded locations in trace order, connected by an OSRM driving route.</p>
        )}
        {invalidLocationCount > 0 && (
          <p role="alert" className="mt-1 text-amber-800 dark:text-amber-300">
            {invalidLocationCount} recorded location{invalidLocationCount === 1 ? "" : "s"} could
            not be shown because its coordinates are invalid.
          </p>
        )}
      </div>
      <TraceMapCanvas stops={validStops} />
    </div>
  );
}
