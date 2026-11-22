import { Suspense } from "react";
import { notFound } from "next/navigation";
import TraceMap from "@/components/TraceMap";
import { Card, Muted } from "@/components/ui";
import { getTraceMapRoute } from "@/lib/traceMap";

export default function RouteTracePage({
  params,
}: {
  params: Promise<{ routeId: string }>;
}) {
  return (
    <Suspense fallback={<Muted>Loading route…</Muted>}>
      <RouteTrace params={params} />
    </Suspense>
  );
}

async function RouteTrace({ params }: { params: Promise<{ routeId: string }> }) {
  const { routeId } = await params;
  let result;
  try {
    result = await getTraceMapRoute(routeId);
  } catch (error) {
    console.error("Unable to load public route stops.", error);
    notFound();
  }

  if (result.stops.length === 0) notFound();

  return (
    <main className="mx-auto w-full max-w-md flex-1 bg-zinc-100">
      <header className="bg-green-900 px-6 pb-6 pt-12 text-white">
        <div className="flex items-center justify-between">
          <span className="text-3xl font-bold">Langers</span>
          <span className="rounded-full bg-green-700 px-3.5 py-1.5 text-sm">Verified trace</span>
        </div>
        <p className="mt-6 text-white/70">You scanned</p>
        <h1 className="text-4xl font-bold leading-tight">Product journey</h1>
        <p className="mt-1 text-white/70">Route #{routeId.slice(-6).toUpperCase()}</p>
      </header>

      <section className="px-6 pt-6">
        <h2 className="text-2xl font-bold">Traceability map</h2>
        <TraceMap
          stops={result.stops}
          error={
            result.unresolvedAddressCount > 0
              ? `${result.unresolvedAddressCount} truck address${
                  result.unresolvedAddressCount === 1 ? "" : "es"
                } could not be located. Other recorded locations are shown.`
              : undefined
          }
        />
      </section>

      <section className="px-6 py-6">
        <h2 className="text-2xl font-bold">Its journey to you</h2>
        <Muted className="mb-4">Every location this route made, in recorded order.</Muted>
        <Card>
          <ol className="divide-y divide-zinc-200">
            {result.stops.map((stop, index) => (
              <li key={stop.id} className="flex items-center gap-4 py-3">
                <span
                  aria-label={`Location step ${index + 1}`}
                  className={`flex h-12 w-12 flex-none items-center justify-center rounded-full font-bold text-white ${
                    index === result.stops.length - 1 ? "bg-green-900" : "bg-green-700"
                  }`}
                >
                  {index + 1}
                </span>
                <div className="flex-1">
                  <p className="font-semibold">{stop.label}</p>
                  {stop.recordedAt && (
                    <Muted>
                      {new Intl.DateTimeFormat("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: "America/Los_Angeles",
                      }).format(new Date(stop.recordedAt))}{" "}
                      PT
                    </Muted>
                  )}
                </div>
                {stop.recordedAt && (
                  <span className="font-medium">
                    {new Intl.DateTimeFormat("en-US", {
                      month: "short",
                      day: "numeric",
                      timeZone: "America/Los_Angeles",
                    }).format(new Date(stop.recordedAt))}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </Card>
      </section>

      <footer className="px-6 py-8 text-center">
        <Muted>Traced with Langers</Muted>
        <Muted>No app or account needed</Muted>
      </footer>
    </main>
  );
}
