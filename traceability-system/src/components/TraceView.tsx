import { Card, Muted } from "@/components/ui";
import type { Trace } from "@/lib/trace";
import TraceMap from "@/components/TraceMap";
import ReportProblem from "@/components/ReportProblem";
import type { TraceMapStop } from "@/lib/traceMap";

// Consumer Web Application: what someone sees after scanning an item's or Route QR code.
// Item fields come from trace_item(); Route itineraries are loaded separately on the server.

type Stop = { key: string; title: string; place: string; date: string; stepNumber?: number };

// Dates in the farm's time zone so the server and the phone render the same text.
const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
const fullFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Los_Angeles",
});

function isLocationDetail(detail: Trace["details"][number]): boolean {
  return /\blocation\b/i.test(detail.label);
}

function detailValue(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export function journeyOf(trace: Trace, mapStops: TraceMapStop[] = []): Stop[] {
  const isRoute = trace.item_type.trim().toLowerCase() === "route";
  const mapLabels = new Set(mapStops.map((stop) => stop.label.trim().toLowerCase()));
  const locations: Stop[] = mapStops.map((stop, index) => {
    const at = stop.recordedAt || trace.created_at;
    return {
      key: `location-${stop.id}`,
      title: stop.label,
      place: fullFormat.format(new Date(at)) + " PT",
      date: dayFormat.format(new Date(at)),
      stepNumber: index + 1,
    };
  });

  trace.details
    .filter(isLocationDetail)
    .forEach((detail) => {
      const place = detailValue(detail.value).trim();
      if (!place || mapLabels.has(place.toLowerCase())) return;
      const at = trace.created_at;
      locations.push({
        key: `detail-${detail.label}`,
        title: detail.label,
        place,
        date: dayFormat.format(new Date(at)),
        stepNumber: locations.length + 1,
      });
    });

  // trace_item() returns newest scan first; the journey reads oldest first.
  const scans = [...trace.scans].reverse().map((scan, index) => ({
      key: scan.id,
      title: index === 0 ? "Scanned in the field" : "Scanned again",
      place: `${fullFormat.format(new Date(scan.scanned_at))} PT`,
      date: dayFormat.format(new Date(scan.scanned_at)),
    }));
  if (isRoute) return locations;
  return [
    { key: "registered", title: `Registered by ${trace.company}`, place: trace.item_type, date: dayFormat.format(new Date(trace.created_at)) },
    ...locations,
    ...scans,
  ];
}

export default function TraceView({
  trace,
  mapStops = [],
  mapError,
  routeFinalizedAt,
}: {
  trace: Trace;
  mapStops?: TraceMapStop[];
  mapError?: string;
  routeFinalizedAt?: string | null;
}) {
  const isRoute = trace.item_type.trim().toLowerCase() === "route";
  const stops = journeyOf(trace, mapStops);
  const facts = trace.details
    .filter((detail) => !isLocationDetail(detail))
    .filter((detail) => !(isRoute && detail.label.trim().toLowerCase() === "route name"))
    .slice(0, 3);

  return (
    <main className="mx-auto w-full max-w-md flex-1 bg-zinc-100">
      <header className="bg-green-900 px-6 pb-6 pt-12 text-white">
        <div className="flex items-center justify-between">
          <span className="text-3xl font-bold">Langers</span>
          <span className="rounded-full bg-green-700 px-3.5 py-1.5 text-sm">Verified trace</span>
        </div>

        <p className="mt-6 text-white/70">You scanned</p>
        <h1 className="text-4xl font-bold leading-tight">{trace.item_type}</h1>
        <p className="mt-1 text-white/70">
          #{trace.id.slice(-6).toUpperCase()} · From {trace.company}
        </p>

        {facts.length > 0 && (
          <div className="mt-5 grid grid-cols-3 gap-2">
            {facts.map((fact) => (
              <div key={fact.label} className="rounded-xl bg-white/10 p-3">
                <p className="text-xs text-white/70">{fact.label}</p>
                <p className="font-bold">{String(fact.value)}</p>
              </div>
            ))}
          </div>
        )}
      </header>

      <section className="px-6 pt-6">
        <h2 className="text-2xl font-bold">Traceability map</h2>
        <Muted className="mb-4">Follow this item’s recorded locations along its journey.</Muted>
        <TraceMap stops={mapStops} error={mapError} />
      </section>

      <section className="px-6 py-6">
        <h2 className="text-2xl font-bold">{isRoute ? "Shipment journey" : "Its journey to you"}</h2>
        <Muted className="mb-4">{isRoute
          ? "Recorded truck stops for this finalized shipment."
          : "Every stop this product made, from our orchard to processing."}</Muted>
        {isRoute && routeFinalizedAt && (
          <Muted className="mb-3">Finalized {fullFormat.format(new Date(routeFinalizedAt))} PT</Muted>
        )}

        <Card>
          {isRoute && stops.length === 0 ? (
            <Muted>This shipment has no finalized route details yet.</Muted>
          ) : <ol className="divide-y divide-zinc-200">
            {stops.map((stop, i) => {
              const routeStop = mapStops.find((entry) => `location-${entry.id}` === stop.key);
              return (
                <li key={stop.key} className="flex items-center gap-4 py-3">
                  <span
                    aria-label={stop.stepNumber ? `Location step ${stop.stepNumber}` : undefined}
                    className={`flex h-12 w-12 flex-none items-center justify-center rounded-full font-bold text-white ${
                      i === stops.length - 1 ? "bg-green-900" : "bg-green-700"
                    }`}
                  >
                    {stop.stepNumber}
                  </span>
                  <div className="flex-1">
                    <p className="font-semibold">{stop.title}</p>
                    <Muted>{stop.place}</Muted>
                    {isRoute && routeStop?.scans && routeStop.scans.length > 0 && (
                      <ul aria-label={`Items scanned at ${stop.title}`} className="mt-2 space-y-1">
                        {routeStop.scans.map((scan) => (
                          <li key={scan.id} className="flex flex-wrap justify-between gap-x-3 text-sm">
                            <span>{scan.label}</span>
                            <Muted>{fullFormat.format(new Date(scan.scannedAt))} PT</Muted>
                          </li>
                        ))}
                      </ul>
                    )}
                    {isRoute && !routeStop?.scans?.length && <Muted>No items scanned at this stop.</Muted>}
                  </div>
                  <span className="font-medium">{stop.date}</span>
                </li>
              );
            })}
          </ol>
          }
          {!isRoute && trace.scans.length === 0 && <Muted className="pt-2">No scans recorded yet.</Muted>}
        </Card>
      </section>

      <ReportProblem itemId={trace.id} company={trace.company} subject={isRoute ? "shipment" : "product"} />

      <footer className="px-6 py-8 text-center">
        <Muted>Traced with Langers</Muted>
        <Muted>No app or account needed</Muted>
      </footer>
    </main>
  );
}
