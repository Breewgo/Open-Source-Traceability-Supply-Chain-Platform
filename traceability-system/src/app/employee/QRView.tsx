"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Button from "@/components/ButtonMobile";
import TraceScanSummary, { pluralItems } from "@/components/TraceScanSummary";
import TruckRouteScanner from "@/components/TruckRouteScanner";
import { Card, ErrorText, Input, Label, Muted } from "@/components/ui";
import type { LinkQueue } from "@/lib/linkQueue";
import { scanQueueFor, type ScanQueue } from "@/lib/scanQueue";
import { createScanFeedback } from "@/lib/scanFeedback";
import { useTraceScanner, type ScanPhase } from "@/lib/useTraceScanner";

const ExpoQRScanner = dynamic(() => import("@/components/ExpoQRScanner"), { ssr: false });
type Props = {
  client: SupabaseClient;
  queue: LinkQueue;
  routeQueue?: ScanQueue;
  routePendingCount?: number;
  routeSyncError?: string | null;
  onRouteQueued?: () => void;
  pendingCount: number;
  online: boolean;
  onQueued: () => void;
  syncError?: string | null;
};
type Scanner = ReturnType<typeof useTraceScanner>;

function SubmitBatch({ scanner, onCancel }: { scanner: Scanner; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const batch = scanner.batch!;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await scanner.submit()) onCancel();
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="submit-batch-title"
      className="m-auto w-[calc(100%_-_2.5rem)] max-w-md rounded-xl bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/40"
      onCancel={(event) => { event.preventDefault(); if (!scanner.saving) onCancel(); }}
    >
      <Card className="mb-0! border-0">
        <form onSubmit={submit}>
          <h2 id="submit-batch-title" className="text-xl font-bold">Submit {batch.traceType.name}?</h2>
          <Muted className="mt-1 font-normal">Check the batch before submitting. Saved links cannot be edited.</Muted>
          <p className="mt-3 break-words text-sm font-medium">
            {batch.traceType.parent_name}: {batch.parent?.id.slice(-8)} · {batch.children.length}{" "}
            {pluralItems(batch.traceType.child_name ?? "Item")}
          </p>
          <fieldset disabled={scanner.saving || scanner.storageError}>
            <Label htmlFor="batch-location">Location (optional)</Label>
            <select
              id="batch-location"
              className="w-full rounded-lg border border-gray-300 bg-white p-3 text-sm font-normal"
              value={batch.link.location_id ?? ""}
              onChange={(event) => scanner.metadata(event.target.value || null, String(batch.link.details.note ?? ""))}
            >
              <option value="">No location</option>
              {scanner.catalog?.locations.map((location) => (
                <option key={location.location_id} value={location.location_id}>{location.name}</option>
              ))}
            </select>
            <Label htmlFor="batch-notes">Notes (optional)</Label>
            <textarea
              id="batch-notes"
              rows={2}
              className="w-full rounded-lg border border-gray-300 p-3 text-sm font-normal"
              value={String(batch.link.details.note ?? "")}
              onChange={(event) => scanner.metadata(batch.link.location_id, event.target.value)}
            />
          </fieldset>
          <ErrorText>{scanner.error}</ErrorText>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Button variant="secondary" disabled={scanner.saving} onClick={onCancel}>Cancel</Button>
            <Button type="submit" disabled={scanner.saving || scanner.storageError}>
              {scanner.saving ? "Saving…" : "Confirm submission"}
            </Button>
          </div>
        </form>
      </Card>
    </dialog>
  );
}

export default function QRViewPage({
  client,
  queue,
  routeQueue,
  routePendingCount = 0,
  routeSyncError,
  onRouteQueued,
  pendingCount,
  online,
  onQueued,
  syncError,
}: Props) {
  const fallbackRouteQueue = useMemo(() => scanQueueFor(queue.scope.userId), [queue.scope.userId]);
  const activeRouteQueue = routeQueue ?? fallbackRouteQueue;

  // A buzz (and beep, unless turned off in Settings) for each scan, so you can keep
  // your eyes on the bins instead of the screen.
  const [feedback] = useState(() => createScanFeedback());
  useEffect(() => {
    // Any tap or key press on the page unlocks sound (iOS counts touchend/click, not every pointerdown).
    const unlock = ["pointerdown", "touchend", "click", "keydown"] as const;
    for (const type of unlock) document.addEventListener(type, feedback.prime, true);
    return () => {
      for (const type of unlock) document.removeEventListener(type, feedback.prime, true);
      feedback.close(); // release the audio when the scanner closes
    };
  }, [feedback]);

  const scanner = useTraceScanner({ client, queue, online, onQueued, onOutcome: feedback });
  const [manual, setManual] = useState<ScanPhase | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [routeMode, setRouteMode] = useState(false);
  const batch = scanner.batch;
  const type = batch?.traceType;
  const parentName = type?.parent_name ?? "parent item";
  const childName = type?.child_name ?? "child item";
  const locked = scanner.loading || scanner.saving || scanner.storageError;

  async function addManual(event: FormEvent) {
    event.preventDefault();
    if (manual && await scanner.scan(manualCode, manual)) { setManualCode(""); setManual(null); }
  }
  function choose(id: string) {
    setManual(null); setManualCode(""); setConfirming(false);
    feedback.reset();
    scanner.selectType(id);
  }
  function chooseMode(route: boolean) {
    setRouteMode(route);
    setConfirming(false);
  }

  // Phones only allow sound after a tap, and camera scans aren't taps, so any tap on
  // the scanner (choosing a type, Scan, Manual add…) unlocks the beep.
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div role="group" aria-label="QR workflow" className="flex gap-2">
        <Button size="sm" variant={routeMode ? "secondary" : "primary"} aria-pressed={!routeMode}
          onClick={() => chooseMode(false)}>Link items</Button>
        <Button size="sm" variant={routeMode ? "primary" : "secondary"} aria-pressed={routeMode}
          onClick={() => chooseMode(true)}>Shipping route</Button>
      </div>
      <section hidden={routeMode} className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-[#65766d]">QR{type ? ` / ${type.name}` : " / Scanning"}</p>
          <h1 className="text-2xl font-bold text-gray-900">{type?.name ?? "QR scanning"}</h1>
          <Muted className="font-normal">{type ? `Review the ${parentName} and ${pluralItems(childName)}, then submit.` : "Choose a trace type to start linking items."}</Muted>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Trace type</span>
            <select aria-label="Trace type" className="max-w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold"
              value={type?.id ?? ""} disabled={locked} onChange={(event) => choose(event.target.value)}>
              {!type && <option value="">Choose a trace type</option>}
              {type && !scanner.catalog?.types.some((entry) => entry.id === type.id) && <option value={type.id}>{type.name} (unavailable)</option>}
              {scanner.catalog?.types.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          <Button size="sm" variant="secondary" disabled={scanner.loading || scanner.saving} onClick={scanner.refresh}>Refresh types</Button>
        </div>
        <ErrorText>{scanner.error}</ErrorText>
        <ErrorText>{syncError}</ErrorText>
        {scanner.notice && <p role="status" className="text-sm font-medium text-primary">{scanner.notice}</p>}
        {scanner.loading && <Muted className="font-normal">Loading trace types and your saved batch…</Muted>}
        {!scanner.loading && !scanner.catalog?.types.length && <Muted className="font-normal">No trace types are available. Ask an admin to add one in Trace Data.</Muted>}
        {scanner.storageError && <Button variant="secondary" onClick={scanner.retryStorage}>Retry saving draft</Button>}
        {batch && !scanner.configured && <Card>
          <ErrorText>This trace configuration changed or no longer accepts child items. Your draft is retained.</ErrorText>
          <Button size="sm" variant="secondary" disabled={locked} onClick={() => {
            if (window.confirm("Start a new batch using the current configuration? This clears this unsent draft.")) void scanner.startNew();
          }}>Start new batch</Button>
        </Card>}
        {batch && <TraceScanSummary batch={batch} phase={scanner.phase} disabled={locked || !scanner.configured}
            checking={scanner.checking} saving={scanner.saving}
          onScanParent={() => { if (scanner.phase !== "parent") feedback.reset(); setManual(null); scanner.setPhase("parent"); }}
          onScanChildren={() => { if (scanner.phase !== "children") feedback.reset(); setManual(null); scanner.setPhase("children"); }}
          onRemove={(id) => { feedback.reset(); scanner.removeChild(id); }}
          onManualAdd={() => { scanner.setPhase(null); setManual(batch.parent ? "children" : "parent"); }}
          onProceed={() => scanner.setPhase(null)} onSubmit={() => setConfirming(true)}>
          {scanner.phase && scanner.configured && !locked && <figure className="flex flex-col items-center gap-3 overflow-hidden rounded-xl bg-gray-900 px-4 py-5">
            <p className="text-sm font-semibold text-white">Expecting {scanner.phase === "parent" ? parentName : childName} scan</p>
            <div className="h-52 w-full max-w-xs overflow-hidden rounded-lg bg-neutral-800">
              <ExpoQRScanner key={batch.link.link_id} onScan={scanner.scan} />
            </div>
            <figcaption className="text-center text-xs font-normal text-gray-300">Scan one {parentName}, then scan multiple {pluralItems(childName)} continuously.</figcaption>
            <Button size="sm" variant="secondary" onClick={() => { setManual(scanner.phase); scanner.setPhase(null); }}>Enter ID manually</Button>
          </figure>}
          {manual && <Card className="mb-0!">
            <form aria-label="Add item manually" onSubmit={addManual}>
              <Label htmlFor="manual-item">{manual === "parent" ? parentName : childName} UUID or trace link</Label>
              <Input id="manual-item" value={manualCode} disabled={locked} autoCapitalize="none" autoCorrect="off"
                onChange={(event) => setManualCode(event.target.value)} placeholder="Enter the ID printed under the QR code" />
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={() => setManual(null)}>Cancel</Button>
                <Button type="submit" disabled={locked || !manualCode.trim()}>Add item</Button>
              </div>
            </form>
          </Card>}
        </TraceScanSummary>}
        <Link href="/items/new" className="text-center text-sm font-semibold text-primary underline">Register a new item</Link>
        <Muted className="text-center text-xs font-normal">{online ? "Online" : "Offline"} · {pendingCount ? `${pendingCount} batch(es) waiting to sync` : "All submitted batches synced"}</Muted>
      </section>
      <TruckRouteScanner active={routeMode} client={client} userId={queue.scope.userId} companyId={queue.scope.companyId}
        queue={activeRouteQueue} pendingCount={routePendingCount} syncError={routeSyncError} online={online}
        onQueued={onRouteQueued ?? onQueued} onBack={() => chooseMode(false)} />
      {confirming && batch && <SubmitBatch scanner={scanner} onCancel={() => setConfirming(false)} />}
    </div>
  );
}
