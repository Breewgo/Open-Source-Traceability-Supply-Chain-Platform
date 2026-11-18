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
  const hasRoute = validStops.length > 1;

  return (
    <div>
      <div aria-live="polite" className="mb-3 min-h-6 text-sm text-zinc-600">
        {error ? (
          <p role="alert">{error}</p>
        ) : validStops.length === 0 ? (
          <p>No truck addresses are linked to this item’s trips yet.</p>
        ) : !hasRoute ? (
          <p>A driving route will appear when this item has trips with at least two truck addresses.</p>
        ) : (
          <p>
            Showing each scanned truck item’s saved address in trip order, connected by an OSRM
            driving route. Stop names are labels; truck addresses determine map locations.
          </p>
        )}
        {invalidLocationCount > 0 && (
          <p role="alert" className="mt-1 text-amber-800">
            {invalidLocationCount} recorded location{invalidLocationCount === 1 ? "" : "s"} could
            not be shown because its coordinates are invalid.
          </p>
        )}
      </div>
      <TraceMapCanvas stops={validStops} />
    </div>
  );
}
