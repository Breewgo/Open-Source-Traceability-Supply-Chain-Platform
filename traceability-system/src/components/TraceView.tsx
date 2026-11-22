import { Card, Muted } from "@/components/ui";
import type { Trace } from "@/lib/trace";
import TraceMap from "@/components/TraceMap";
import ReportProblem from "@/components/ReportProblem";
import type { TraceMapStop } from "@/lib/traceMap";

// Consumer Web Application: what someone sees after scanning a product's QR code.
// Everything comes from trace_item(), which only returns fields marked public.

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

function isValidLocation(stop: TraceMapStop): boolean {
  return (
    Number.isFinite(stop.latitude) &&
    Number.isFinite(stop.longitude) &&
    stop.latitude >= -90 &&
    stop.latitude <= 90 &&
    stop.longitude >= -180 &&
    stop.longitude <= 180
  );
}

export function journeyOf(trace: Trace, mapStops: TraceMapStop[] = []): Stop[] {
  const validStops = mapStops.filter(isValidLocation);
  const mapLabels = new Set(validStops.map((stop) => stop.label.trim().toLowerCase()));
  const locations: Stop[] = validStops.map((stop, index) => {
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
}: {
  trace: Trace;
  mapStops?: TraceMapStop[];
  mapError?: string;
}) {
  
  const stops = journeyOf(trace, mapStops);
  const facts = trace.details.filter((detail) => !isLocationDetail(detail)).slice(0, 3);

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
        <h2 className="text-2xl font-bold">Its journey to you</h2>
        <Muted className="mb-4">Every stop this product made, from our orchard to processing.</Muted>

        <Card>
          <ol className="divide-y divide-zinc-200">
            {stops.map((stop, i) => (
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
                </div>
                <span className="font-medium">{stop.date}</span>
              </li>
            ))}
          </ol>
          {trace.scans.length === 0 && <Muted className="pt-2">No scans recorded yet.</Muted>}
        </Card>
      </section>

      <ReportProblem itemId={trace.id} company={trace.company} />

      <footer className="px-6 py-8 text-center">
        <Muted>Traced with Langers</Muted>
        <Muted>No app or account needed</Muted>
      </footer>
    </main>
  );
}
