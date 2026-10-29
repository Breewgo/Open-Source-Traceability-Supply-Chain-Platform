import { Suspense } from "react";
import { notFound } from "next/navigation";
import TraceView from "@/components/TraceView";
import { Muted } from "@/components/ui";
import { loadTrace } from "@/lib/trace";
import { getTraceMapStops } from "@/lib/traceMap";

// Consumer Web Application: public, no login. The QR code on a bin opens this page.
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
  const mapStops = await getTraceMapStops(itemId);
  return <TraceView trace={result.trace} mapStops={mapStops} />;
}

function Message({ text }: { text: string }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-12">
      <h1 className="mb-2 text-2xl font-bold">Product history</h1>
      <Muted>{text}</Muted>
    </main>
  );
}
