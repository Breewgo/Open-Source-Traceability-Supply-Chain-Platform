import { Suspense } from "react";
import { notFound } from "next/navigation";
import TraceView from "@/components/TraceView";
import { Muted } from "@/components/ui";
import { loadTrace } from "@/lib/trace";
import { getRouteTraceStops, getTraceMapStops, type TraceMapStop } from "@/lib/traceMap";

// Consumer Web Application: public, no login. Item QR codes open this page.
export default function TracePage({ params }: PageProps<"/trace/[itemId]">) {
  return (
    <Suspense fallback={<Message text="Loading…" />}>
      <ItemTrace params={params} />
    </Suspense>
  );
}

// Fetched on every request (not cached), so new scans show up right away.
async function ItemTrace({ params }: { params: PageProps<"/trace/[itemId]">["params"] }) {
  const { itemId } = await params;
  const result = await loadTrace(itemId);
  if ("notFound" in result) notFound();
  if ("error" in result) return <Message text={result.error} />;
  let mapStops: TraceMapStop[] = [];
  let routeFinalizedAt: string | null = null;
  let mapError: string | undefined;
  try {
    if (result.trace.item_type.trim().toLowerCase() === "route") {
      const routeResult = await getRouteTraceStops(itemId);
      mapStops = routeResult.stops;
      routeFinalizedAt = routeResult.finalizedAt;
    } else {
      const mapResult = await getTraceMapStops(itemId);
      mapStops = mapResult.stops;
    }
  } catch (error) {
    console.error("Unable to load public trace stops.", error);
    mapError = "We couldn't load this item's recorded locations. Please try again.";
  }
  return <TraceView trace={result.trace} mapStops={mapStops} mapError={mapError} routeFinalizedAt={routeFinalizedAt} />;
}

function Message({ text }: { text: string }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-12">
      <h1 className="mb-2 text-2xl font-bold">Product history</h1>
      <Muted>{text}</Muted>
    </main>
  );
}
